import { defaultConfig, type EnsembleConfig, type Topology } from "./config";
import { peerPullShare, settledMetrics, simulateEnsemble } from "./model";
import { axes, observable, readNumber, readString, result } from "../support/evaluation";
import type { EvaluationOutput, FactorValue, ObservableRecord } from "../../curriculum/contracts";

type Factors = Readonly<Record<string, FactorValue>>;

export const runSeconds = 8;
/** Readings average the second half of a run, after the start has worn off. */
const settledFromSeconds = 4;

export const lockInConfig = (factors: Factors): EnsembleConfig => ({
  ...defaultConfig,
  musicianCount: Math.round(readNumber(factors, "musicianCount")),
  tempoBpm: readNumber(factors, "tempoBpm"),
  tempoSpreadBpm: readNumber(factors, "tempoSpreadBpm"),
  couplingStrength: readNumber(factors, "couplingStrength"),
  latencySeconds: 0.012,
});

export const delayConfig = (factors: Factors): EnsembleConfig => ({
  ...defaultConfig,
  latencySeconds: readNumber(factors, "latencyMs") / 1000,
  jitterSeconds: readNumber(factors, "jitterMs") / 1000,
  couplingStrength: readNumber(factors, "couplingStrength"),
  topology: readString(factors, "topology") as Topology,
});

export const clickConfig = (factors: Factors): EnsembleConfig => ({
  ...defaultConfig,
  clickTrackStrength: readNumber(factors, "clickTrackStrength"),
  couplingStrength: readNumber(factors, "couplingStrength"),
  tempoSpreadBpm: readNumber(factors, "tempoSpreadBpm"),
  tempoBpm: readNumber(factors, "tempoBpm"),
  topology: "click-track",
});

export function evaluateLockInAndOrder(factors: Factors): EvaluationOutput {
  const config = lockInConfig(factors);
  return evaluateEnsemble(config, `Fixed here: everyone hears everyone, ${config.latencySeconds * 1000} ms late.`);
}

export function evaluateDelayJitterTopology(factors: Factors): EvaluationOutput {
  const config = delayConfig(factors);
  return evaluateEnsemble(config, `Fixed here: ${config.musicianCount} players around ${config.tempoBpm} BPM, up to ${config.tempoSpreadBpm} BPM apart from it.`);
}

export function evaluateExternalPulseOrPeerAdaptation(factors: Factors): EvaluationOutput {
  const config = clickConfig(factors);
  return evaluateEnsemble(config, `Fixed here: ${config.musicianCount} players who hear each other ${config.latencySeconds * 1000} ms late.`, [
    observable({ id: "peerShare", label: "Peers' share of the possible pull", value: peerPullShare(config) * 100, unit: "%", claimId: "heuristic.transparent", precision: 0 }),
  ]);
}

function evaluateEnsemble(config: EnsembleConfig, fixedSettings: string, extra: readonly ObservableRecord[] = []): EvaluationOutput {
  const { samples } = simulateEnsemble(config, runSeconds);
  const { coherence, phaseSpread } = settledMetrics(samples, settledFromSeconds);
  const beatMs = 60_000 / config.tempoBpm;
  return result({
    headline: "How closely the players agree",
    result: `r = ${coherence.toFixed(3)}`,
    observables: [
      observable({ id: "coherence", label: "Order parameter r", value: coherence, unit: null, claimId: "model.ensemble", precision: 3, aggregation: "terminal-mean" }),
      observable({ id: "phaseSpread", label: "Phase spread", value: phaseSpread, unit: "rad", claimId: "model.ensemble", precision: 2, aggregation: "terminal-mean" }),
      observable({ id: "phaseSpreadEquivalent", label: "Spread in time", value: (phaseSpread / (2 * Math.PI)) * beatMs, unit: "ms", claimId: "model.ensemble", precision: 0, aggregation: "terminal-mean" }),
      ...extra,
    ],
    trace: samples.flatMap((sample) => [
      { x: sample.time, y: sample.coherence, series: "Order parameter r" },
      { x: sample.time, y: sample.phaseSpread / Math.PI, series: "Phase spread / pi" },
    ]),
    visualKind: "network",
    annotation: `Readings average seconds ${settledFromSeconds} to ${runSeconds} of a simulation, not of real players. ${fixedSettings}`,
    traceAxes: axes("Time", "s", "Agreement", null),
  });
}
