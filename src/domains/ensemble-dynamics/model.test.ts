import { describe, expect, it } from "vitest";
import { defaultConfig, type EnsembleConfig } from "./config";
import {
  delayedPhase,
  jitterGain,
  listeningWeight,
  naturalTempoOffsets,
  peerPullShare,
  phaseMetrics,
  settledMetrics,
  simulateEnsemble,
} from "./model";

const TAU = Math.PI * 2;
const agreement = (patch: Partial<EnsembleConfig>): number => settledMetrics(simulateEnsemble({ ...defaultConfig, ...patch }, 8).samples, 4).coherence;

describe("phase readings", () => {
  it("reads 1 for equal phases, 0 for opposite ones, and the angle error in radians", () => {
    expect(phaseMetrics([1, 1, 1 + TAU])).toEqual({ coherence: 1, phaseSpread: expect.closeTo(0, 9) });
    expect(phaseMetrics([0, Math.PI]).coherence).toBeCloseTo(0, 12);
    const pair = phaseMetrics([-0.2, 0.2]);
    expect(pair.coherence).toBeCloseTo(Math.cos(0.2), 12);
    expect(pair.phaseSpread).toBeCloseTo(0.2, 12);
  });

  it("averages only the settled part of a run", () => {
    const samples = [0, 4, 8].map((time, index) => ({ time, coherence: [0, 0.4, 0.8][index], phaseSpread: [3, 2, 1][index] }));
    expect(settledMetrics(samples, 4)).toEqual({ coherence: expect.closeTo(0.6, 12), phaseSpread: 1.5 });
  });
});

describe("ensemble parts", () => {
  it("lets each arrangement decide who is heard", () => {
    const heardBy = (topology: EnsembleConfig["topology"], to: number) => [0, 1, 2, 3].map((from) => listeningWeight(topology, from, to));
    expect(heardBy("all-to-all", 1)).toEqual([1, 0, 1, 1]);
    expect(heardBy("leader-follower", 1)).toEqual([1, 0, 0, 0]);
    expect(heardBy("leader-follower", 0)).toEqual([0, 0, 0, 0]);
    expect(heardBy("sections", 1)).toEqual([1, 0, 0.35, 0.35]);
  });

  it("spreads natural tempi from one end to the other, unevenly, with a moderate leader", () => {
    for (const count of [2, 8, 24]) {
      const offsets = naturalTempoOffsets(count, "all-to-all");
      expect(Math.max(...offsets)).toBeCloseTo(1, 12);
      expect(Math.min(...offsets)).toBeCloseTo(-1, 12);
      expect(offsets.reduce((sum, value) => sum + value, 0)).toBeCloseTo(0, 9);
    }
    const led = naturalTempoOffsets(8, "leader-follower");
    expect(Math.abs(led[0])).toBe(Math.min(...led.map(Math.abs)));
  });

  it("weakens the peer pull as delay variation grows, whatever the delay", () => {
    expect(jitterGain(0)).toBe(1);
    expect(jitterGain(0.02)).toBeCloseTo(0.5, 12);
    expect(jitterGain(0.08)).toBeCloseTo(0.2, 12);
  });

  it("reads a delayed phase between two steps and runs freely before the start", () => {
    const rows = [Float64Array.of(0), Float64Array.of(0.2), Float64Array.of(0.6)];
    expect(delayedPhase(rows, [5], 0, 0.005, 0.01)).toBeCloseTo(0.1, 12);
    expect(delayedPhase(rows, [5], 0, 0.015, 0.01)).toBeCloseTo(0.4, 12);
    expect(delayedPhase(rows, [5], 0, 0.02, 0.01)).toBeCloseTo(0.6, 12);
    expect(delayedPhase(rows, [5], 0, -0.1, 0.01)).toBeCloseTo(-0.5, 12);
  });

  it("compares the strongest pull of the peers with that of the click", () => {
    const config: EnsembleConfig = { ...defaultConfig, musicianCount: 5, couplingStrength: 1.5, clickTrackStrength: 1, topology: "click-track" };
    expect(peerPullShare(config)).toBeCloseTo(3 / 4, 12);
    expect(peerPullShare({ ...config, clickTrackStrength: 0 })).toBe(1);
    expect(peerPullShare({ ...config, couplingStrength: 0, clickTrackStrength: 0 })).toBe(0);
  });
});

describe("ensemble simulation", () => {
  it("takes the first step the equation prescribes", () => {
    const config: EnsembleConfig = { ...defaultConfig, musicianCount: 2, tempoBpm: 60, tempoSpreadBpm: 0, couplingStrength: 1, latencySeconds: 0 };
    const start = [0.41 * Math.sin(1.73), Math.PI + 0.41 * Math.sin(3.46)];
    const { finalPhases } = simulateEnsemble(config, 0.01);
    const expected = [0, 1].map((player) => start[player] + (TAU + Math.sin(start[1 - player] - start[player])) * 0.01);
    finalPhases.forEach((phase, player) => { expect(phase * TAU).toBeCloseTo(expected[player], 9); });
  });

  it("follows a click ahead of the players forwards, not backwards", () => {
    const config: EnsembleConfig = { ...defaultConfig, musicianCount: 2, tempoBpm: 60, tempoSpreadBpm: 0, couplingStrength: 0, clickTrackStrength: 4, topology: "click-track" };
    const { finalPhases } = simulateEnsemble(config, 8);
    // After eight whole beats a locked player stands at the start of the beat again.
    for (const phase of finalPhases) expect(Math.min(phase, 1 - phase)).toBeLessThan(0.005);
  });

  it.each([8, 16, 24])("shows no agreement among %i players who do not listen, at any tempo spread", (musicianCount) => {
    for (let tempoSpreadBpm = 6; tempoSpreadBpm <= 30; tempoSpreadBpm += 1) {
      expect(agreement({ musicianCount, tempoSpreadBpm, tempoBpm: 104, couplingStrength: 0 }), `spread ${tempoSpreadBpm}`).toBeLessThan(0.45);
    }
  });

  it("gains agreement with stronger adjustment and loses it with a wider tempo spread", () => {
    const by = <Key extends keyof EnsembleConfig>(key: Key, values: readonly EnsembleConfig[Key][], base: Partial<EnsembleConfig>) => values.map((value) => agreement({ ...base, [key]: value }));
    const falls = (values: readonly number[]) => values.every((value, index) => index === 0 || value < values[index - 1]);

    expect(falls(by("couplingStrength", [4, 2, 1, 0.5, 0.25], { tempoBpm: 104, tempoSpreadBpm: 12 }))).toBe(true);
    expect(falls(by("tempoSpreadBpm", [0, 6, 12, 18, 24, 30], { tempoBpm: 104, couplingStrength: 1 }))).toBe(true);
  });

  it.each(["all-to-all", "leader-follower"] as const)("loses agreement as delay or its variation grows (%s)", (topology) => {
    const base: Partial<EnsembleConfig> = { topology, couplingStrength: 1.1, latencySeconds: 0.055, jitterSeconds: 0.018 };
    const delays = [0, 0.051, 0.055, 0.1, 0.15, 0.2, 0.25].map((latencySeconds) => agreement({ ...base, latencySeconds }));
    const variations = [0, 0.01, 0.018, 0.04, 0.08].map((jitterSeconds) => agreement({ ...base, jitterSeconds }));

    for (const values of [delays, variations]) values.slice(1).forEach((value, index) => { expect(value).toBeLessThan(values[index]); });
  });

  it("places each player's beats where their phase completes a turn", () => {
    const config: EnsembleConfig = { ...defaultConfig, musicianCount: 2, tempoBpm: 120, tempoSpreadBpm: 0, couplingStrength: 0 };
    const { beats } = simulateEnsemble(config, 8);
    const start = [0.41 * Math.sin(1.73), Math.PI + 0.41 * Math.sin(3.46)];

    beats.forEach((times, player) => {
      expect(times[0]).toBeCloseTo((TAU - start[player]) / (2 * TAU), 9);
      times.slice(1).forEach((time, index) => { expect(time - times[index]).toBeCloseTo(0.5, 9); });
    });
  });

  it("samples every tenth of a second up to the declared end", () => {
    const { samples } = simulateEnsemble(defaultConfig, 8);
    expect(samples).toHaveLength(81);
    expect(samples[80].time).toBeCloseTo(8, 9);
  });

  it("rejects settings outside the advertised limits", () => {
    const invalid: Partial<EnsembleConfig>[] = [
      { musicianCount: 1 }, { musicianCount: 2.5 }, { musicianCount: Number.NaN }, { tempoBpm: 0 }, { tempoBpm: Number.POSITIVE_INFINITY },
      { tempoSpreadBpm: -0.5 }, { couplingStrength: -0.1 }, { latencySeconds: -0.001 }, { jitterSeconds: -0.001 }, { clickTrackStrength: -0.1 },
      { topology: "mesh" as EnsembleConfig["topology"] },
    ];
    for (const patch of invalid) expect(() => simulateEnsemble({ ...defaultConfig, ...patch }, 0.02)).toThrow(RangeError);
    expect(() => simulateEnsemble(defaultConfig, -1)).toThrow(RangeError);
    expect(() => simulateEnsemble(defaultConfig, 0.1, 0)).toThrow(RangeError);
  });
});
