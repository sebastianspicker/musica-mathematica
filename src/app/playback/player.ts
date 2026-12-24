/** Moves the playhead through a lesson and plays its score in step with it. */
import type { SoundEvent } from "../../curriculum/presentation";
import { sameJson } from "../../learning/portfolio/validate";
import { heldAt, mixScale } from "./soundPlan";
import type { SoundOutput, SoundRun } from "./soundOutput";

export type PlaybackSnapshot = Readonly<{
  /** Rounded down to tenths of a second, so that the transport is not drawn again for every frame. */
  playhead: number;
  running: boolean;
  soundOn: boolean;
  volume: number;
  moving: boolean;
  problem: string | null;
}>;

export type PlaybackClock = Readonly<{
  /** Seconds. */
  now: () => number;
  requestFrame: (callback: () => void) => number;
  cancelFrame: (frame: number) => void;
}>;

/** Notes are handed to the device this far ahead, so a slow frame does not leave a gap. */
const lookAheadSeconds = 1;
/** The first note needs a moment to reach the device. */
const leadSeconds = 0.06;
/** A dragged control settles before the score is replaced. */
const settleSeconds = 0.1;
/** Some browsers never answer when a device cannot be opened. */
const unlockSeconds = 2;

export type Player = ReturnType<typeof createPlayer>;

export function createPlayer({ duration, clock, output, moving: initiallyMoving }: Readonly<{ duration: number; clock: PlaybackClock; output: SoundOutput; moving: boolean }>) {
  let events: readonly SoundEvent[] = [];
  let running = false;
  let soundOn = false;
  let moving = initiallyMoving;
  let volume = 0.5;
  let problem: string | null = null;
  let playhead = 0;
  let position = (): number => playhead;
  let frame: number | null = null;
  let run: Readonly<{ sound: SoundRun; startsAt: number; from: number }> | null = null;
  let next = 0;
  let replaceAt: number | null = null;
  let giveUpAt: number | null = null;
  // Each start gets a number, so an answer from the device that arrives after a pause is ignored.
  let take = 0;
  const listeners = new Set<() => void>();
  let snapshot: PlaybackSnapshot = read();

  function read(): PlaybackSnapshot {
    return { playhead: Math.floor(playhead * 10 + 1e-6) / 10, running, soundOn, volume, moving, problem };
  }

  function publish(): void {
    const latest = read();
    if ((Object.keys(latest) as (keyof PlaybackSnapshot)[]).some((key) => latest[key] !== snapshot[key])) snapshot = latest;
    for (const listener of listeners) listener();
  }

  function silence(): void {
    take += 1;
    run?.sound.close();
    run = null;
    replaceAt = null;
    giveUpAt = null;
  }

  function startSilently(from: number): void {
    const startedAt = clock.now();
    position = () => from + clock.now() - startedAt;
  }

  function startSounding(from: number): void {
    const startsAt = output.now() + leadSeconds;
    run = { sound: output.open(mixScale(events)), startsAt, from };
    position = () => Math.max(from, from + output.now() - output.delay() - startsAt);
    for (const event of heldAt(events, from)) run.sound.play(event, startsAt);
    next = events.findIndex((event) => event.at >= from);
    if (next < 0) next = events.length;
    schedule();
  }

  function schedule(): void {
    if (!run) return;
    const { sound, startsAt, from } = run;
    const horizon = from + output.now() - startsAt + lookAheadSeconds;
    for (; next < events.length && events[next].at < horizon; next += 1) sound.play(events[next], startsAt + events[next].at - from);
  }

  function failSound(from: number): void {
    silence();
    soundOn = false;
    problem = "This browser could not start the sound.";
    startSilently(from);
    publish();
  }

  /** Starts or restarts at a position, with sound when it is on and the setting has a score. */
  function begin(from: number): void {
    silence();
    playhead = from;
    if (!soundOn || events.length === 0) {
      startSilently(from);
    } else {
      const current = take;
      position = () => from;
      giveUpAt = clock.now() + unlockSeconds;
      output.unlock().then(() => {
        if (current !== take) return;
        giveUpAt = null;
        startSounding(from);
      }).catch(() => {
        if (current === take) failSound(from);
      });
    }
    frame ??= clock.requestFrame(tick);
  }

  function tick(): void {
    frame = null;
    if (!running) return;
    if (giveUpAt !== null && clock.now() >= giveUpAt) failSound(playhead);
    if (replaceAt !== null && clock.now() >= replaceAt) begin(position());
    playhead = Math.min(duration, position());
    schedule();
    if (playhead >= duration) {
      // The last note rings out by itself.
      run = null;
      stopAt(duration);
      return;
    }
    publish();
    frame ??= clock.requestFrame(tick);
  }

  function stopAt(at: number): void {
    silence();
    running = false;
    playhead = Math.min(duration, Math.max(0, at));
    position = () => playhead;
    if (frame !== null) clock.cancelFrame(frame);
    frame = null;
    publish();
  }

  return {
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: (): PlaybackSnapshot => snapshot,
    /** Position of the drawn line, or null when there is none to draw. */
    drawnPlayhead: (): number | null => ((running && !moving) || (!running && playhead === 0) ? null : playhead),
    play: (): void => {
      if (running) return;
      running = true;
      begin(playhead >= duration ? 0 : playhead);
      publish();
    },
    pause: (): void => { if (running) stopAt(position()); },
    step: (seconds: number): void => { if (!running) stopAt(playhead + seconds); },
    reset: (): void => { stopAt(0); },
    /** The score of the run being heard; an empty one is silent. */
    setEvents: (score: readonly SoundEvent[]): void => {
      // Recording a run hands over the same notes in a new list.
      if (sameJson(score, events)) return;
      events = score;
      if (!running || !soundOn) return;
      // The notes already handed over belong to the old setting.
      if (run) next = events.length;
      replaceAt = clock.now() + settleSeconds;
    },
    setSoundOn: (on: boolean): void => {
      if (on === soundOn) return;
      soundOn = on;
      problem = null;
      // The click that switches sound on is the browser's permission, even if this setting is silent.
      if (on) output.unlock().catch(() => undefined);
      if (running) begin(position());
      publish();
    },
    setVolume: (level: number): void => {
      if (!Number.isFinite(level)) return;
      volume = Math.min(1, Math.max(0, level));
      output.setVolume(volume);
      publish();
    },
    setMoving: (on: boolean): void => {
      moving = on;
      publish();
    },
    dispose: (): void => {
      if (running) stopAt(position());
      silence();
      output.dispose();
    },
  };
}
