import { describe, expect, it } from "vitest";
import type { SoundEvent } from "../../curriculum/presentation";
import { createPlayer } from "./player";
import type { SoundOutput } from "./soundOutput";
import { heldAt, levelAt, mixScale, oscillatorLead } from "./soundPlan";

const click = (at: number, frequencyHz = 440): SoundEvent => ({ at, duration: 0.05, frequencyHz, gain: 1 });

function bench(options: Readonly<{ unlock?: () => Promise<void>; duration?: number }> = {}) {
  let time = 0;
  let pending: (() => void) | null = null;
  const played: { event: SoundEvent; when: number; run: number }[] = [];
  const closed: number[] = [];
  let runs = 0;
  let disposed = 0;
  const output: SoundOutput = {
    unlock: options.unlock ?? (() => Promise.resolve()),
    now: () => time + 100, // the device clock has its own zero
    delay: () => 0,
    open: () => {
      const run = runs += 1;
      return { play: (event, when) => { played.push({ event, when: when - 100, run }); }, close: () => { closed.push(run); } };
    },
    setVolume: () => undefined,
    dispose: () => { disposed += 1; },
  };
  const player = createPlayer({
    duration: options.duration ?? 8,
    moving: true,
    output,
    clock: { now: () => time, requestFrame: (callback) => { pending = callback; return 1; }, cancelFrame: () => { pending = null; } },
  });
  return {
    player, played, closed,
    get runs() { return runs; },
    get disposed() { return disposed; },
    get waiting() { return pending !== null; },
    settle: () => new Promise((resolve) => { setTimeout(resolve, 0); }),
    advance: (seconds: number, frames = Math.round(seconds * 60)) => {
      for (let index = 0; index < frames; index += 1) {
        time += seconds / frames;
        const callback = pending;
        pending = null;
        callback?.();
      }
    },
  };
}

describe("player", () => {
  it("moves with the clock, not with the number of frames, and stops at the end", () => {
    const smooth = bench();
    const halting = bench();
    smooth.player.play();
    halting.player.play();
    smooth.advance(3);
    halting.advance(3, 2);
    expect(smooth.player.getSnapshot().playhead).toBeCloseTo(3, 6);
    expect(halting.player.getSnapshot().playhead).toBeCloseTo(3, 6);
    smooth.advance(6);
    expect(smooth.player.getSnapshot()).toMatchObject({ playhead: 8, running: false });
    expect(smooth.waiting).toBe(false);
    smooth.player.play();
    expect(smooth.player.getSnapshot()).toMatchObject({ playhead: 0, running: true });
  });

  it("makes no sound until sound is switched on", async () => {
    const test = bench();
    test.player.setEvents([click(0), click(1)]);
    test.player.play();
    await test.settle();
    test.advance(2);
    expect(test.runs).toBe(0);
  });

  it("plays every event exactly once at its own time, whatever the frame rate", async () => {
    const test = bench();
    const score = Array.from({ length: 80 }, (_, index) => click(index / 10));
    test.player.setEvents(score);
    test.player.setSoundOn(true);
    test.player.play();
    await test.settle();
    for (const pause of [0.016, 0.4, 0.05, 0.9, 0.016, 0.7]) test.advance(pause, 1);
    test.advance(6);
    expect(test.played.map(({ event }) => event.at)).toEqual(score.map((event) => event.at));
    for (const { event, when } of test.played) expect(when - test.played[0].when).toBeCloseTo(event.at, 6);
  });

  it("goes on undisturbed when the same notes arrive in a new list", async () => {
    const test = bench();
    test.player.setEvents([click(0), click(1)]);
    test.player.setSoundOn(true);
    test.player.play();
    await test.settle();
    test.advance(0.5);
    test.player.setEvents([click(0), click(1)]);
    test.advance(1);
    expect(test.runs).toBe(1);
    expect(test.played.map(({ event }) => event.at)).toEqual([0, 1]);
    test.player.setEvents([click(0), click(2)]);
    test.advance(0.3);
    await test.settle();
    expect(test.runs).toBe(2);
  });

  it("plays 120 beats per minute half a second apart", async () => {
    const test = bench();
    test.player.setEvents([0, 0.5, 1, 1.5].map((at) => click(at)));
    test.player.setSoundOn(true);
    test.player.play();
    await test.settle();
    test.advance(2);
    expect(test.played.slice(1).map(({ when }, index) => Number((when - test.played[index].when).toFixed(6)))).toEqual([0.5, 0.5, 0.5]);
  });

  it("takes back what was handed over when it is paused, and starts again inside a held note", async () => {
    const test = bench();
    test.player.setEvents([{ at: 3, duration: 1, frequencyHz: 440, gain: 1 }, click(5)]);
    test.player.setSoundOn(true);
    test.player.play();
    await test.settle();
    test.advance(3.26);
    test.player.pause();
    expect(test.closed).toEqual([1]);
    expect(test.player.getSnapshot().playhead).toBe(3.2);
    test.player.play();
    await test.settle();
    const resumed = test.played.filter(({ run }) => run === 2)[0];
    expect(resumed.event.duration).toBeCloseTo(0.8, 2);
    expect(resumed.event.at).toBeCloseTo(3.2, 2);
  });

  it("does not start a run that was paused before the device answered", async () => {
    let answer: () => void = () => undefined;
    const test = bench({ unlock: () => new Promise((resolve) => { answer = resolve; }) });
    test.player.setEvents([click(0)]);
    test.player.setSoundOn(true);
    test.player.play();
    test.player.pause();
    answer();
    await test.settle();
    expect(test.runs).toBe(0);
  });

  it("goes on silently and says so when the device fails or never answers", async () => {
    const failing = bench({ unlock: () => Promise.reject(new Error("no device")) });
    failing.player.setEvents([click(0)]);
    failing.player.setSoundOn(true);
    failing.player.play();
    await failing.settle();
    failing.advance(1);
    expect(failing.player.getSnapshot()).toMatchObject({ running: true, soundOn: false, playhead: 1 });
    expect(failing.player.getSnapshot().problem).toMatch(/could not start/);

    const mute = bench({ unlock: () => new Promise(() => undefined) });
    mute.player.setEvents([click(0)]);
    mute.player.setSoundOn(true);
    mute.player.play();
    mute.advance(3);
    expect(mute.player.getSnapshot().problem).toMatch(/could not start/);
    expect(mute.player.getSnapshot().playhead).toBeGreaterThan(0.8);
  });

  it("replaces the score from where it is once a control has settled", async () => {
    const test = bench();
    test.player.setEvents(Array.from({ length: 16 }, (_, index) => click(index / 2, 440)));
    test.player.setSoundOn(true);
    test.player.play();
    await test.settle();
    test.advance(2);
    for (const pitch of [500, 600, 700]) {
      test.player.setEvents(Array.from({ length: 32 }, (_, index) => click(index / 4, pitch)));
      test.advance(0.03, 2);
    }
    test.advance(0.2);
    await test.settle();
    test.advance(1);
    expect(test.runs).toBe(2);
    expect(test.closed).toEqual([1]);
    const replaced = test.played.filter(({ run }) => run === 2);
    expect(new Set(replaced.map(({ event }) => event.frequencyHz))).toEqual(new Set([700]));
    expect(replaced[0].event.at).toBeGreaterThan(2);
    expect(replaced[0].event.at).toBeLessThan(2.6);
  });

  it("steps, resets and hides the line when motion is off", () => {
    const { player } = bench();
    expect(player.drawnPlayhead()).toBeNull();
    player.step(0.5);
    expect(player.drawnPlayhead()).toBe(0.5);
    for (let index = 0; index < 20; index += 1) player.step(0.5);
    expect(player.getSnapshot().playhead).toBe(8);
    player.reset();
    expect(player.drawnPlayhead()).toBeNull();
    player.setMoving(false);
    player.play();
    expect(player.drawnPlayhead()).toBeNull();
  });

  it("leaves nothing running when it is disposed, and can be used again", () => {
    const test = bench();
    for (let index = 0; index < 2; index += 1) {
      test.player.play();
      test.advance(0.5);
      test.player.dispose();
      expect(test.waiting).toBe(false);
    }
    expect(test.disposed).toBe(2);
  });
});

describe("sound plan", () => {
  it("scales a chord so that the notes together stay at the ceiling", () => {
    const chord = [1, 1, 1].map((gain, index): SoundEvent => ({ at: 0, duration: 1, frequencyHz: 200 + index, gain }));
    expect(mixScale(chord)).toBeCloseTo(1 / 3, 6);
    expect(mixScale([click(0), click(1)])).toBe(1);
    expect(mixScale([])).toBe(1);
  });

  it("counts overlapping grains by their faded level, so a steady tone keeps its level", () => {
    const grains = Array.from({ length: 40 }, (_, index): SoundEvent => ({ at: index * 0.02, duration: 0.04, frequencyHz: 300, gain: 1, shape: "grain" }));
    expect(mixScale(grains)).toBeCloseTo(1, 6);
  });

  it("lines up the waves of overlapping grains", () => {
    const frequencyHz = 317;
    const grains = Array.from({ length: 20 }, (_, index): SoundEvent => ({ at: index * 0.02, duration: 0.04, frequencyHz, gain: 1, shape: "grain" }));
    for (let time = 0.05; time < 0.35; time += 0.0007) {
      const sum = grains.reduce((total, grain) => {
        const started = grain.at - oscillatorLead(grain);
        return total + levelAt(grain, time - grain.at) * Math.sin(2 * Math.PI * frequencyHz * (time - started));
      }, 0);
      expect(sum).toBeCloseTo(Math.sin(2 * Math.PI * frequencyHz * time), 6);
    }
  });

  it("finds held notes only", () => {
    expect(heldAt([click(0), { at: 1, duration: 2, frequencyHz: 220, gain: 0.5 }, click(4)], 1.5)).toEqual([{ at: 1.5, duration: 1.5, frequencyHz: 220, gain: 0.5 }]);
  });
});
