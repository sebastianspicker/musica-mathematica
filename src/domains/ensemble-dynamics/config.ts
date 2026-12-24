/** Configuration contract, bounds, and validation for the ensemble-dynamics domain model. */
export type Topology = "all-to-all" | "leader-follower" | "sections" | "click-track";

export type EnsembleConfig = {
  musicianCount: number;
  tempoBpm: number;
  tempoSpreadBpm: number;
  couplingStrength: number;
  latencySeconds: number;
  jitterSeconds: number;
  topology: Topology;
  clickTrackStrength: number;
};

export const ensembleConfigBounds = {
  musicianCount: { min: 2, max: 24, step: 1 },
  tempoBpm: { min: 40, max: 220, step: 1 },
  tempoSpreadBpm: { min: 0, max: 30, step: 0.5 },
  couplingStrength: { min: 0, max: 4, step: 0.05 },
  latencySeconds: { min: 0, max: 0.25, step: 0.001 },
  jitterSeconds: { min: 0, max: 0.08, step: 0.001 },
  clickTrackStrength: { min: 0, max: 4, step: 0.05 },
} as const;

export function assertValidEnsembleConfig(config: EnsembleConfig): void {
  assertBoundedNumber("musicianCount", config.musicianCount, ensembleConfigBounds.musicianCount);
  if (!Number.isInteger(config.musicianCount)) {
    throw new RangeError("musicianCount must be an integer.");
  }

  assertBoundedNumber("tempoBpm", config.tempoBpm, ensembleConfigBounds.tempoBpm);
  assertBoundedNumber(
    "tempoSpreadBpm",
    config.tempoSpreadBpm,
    ensembleConfigBounds.tempoSpreadBpm,
  );
  assertBoundedNumber(
    "couplingStrength",
    config.couplingStrength,
    ensembleConfigBounds.couplingStrength,
  );
  assertBoundedNumber("latencySeconds", config.latencySeconds, ensembleConfigBounds.latencySeconds);
  assertBoundedNumber("jitterSeconds", config.jitterSeconds, ensembleConfigBounds.jitterSeconds);
  assertBoundedNumber(
    "clickTrackStrength",
    config.clickTrackStrength,
    ensembleConfigBounds.clickTrackStrength,
  );

  if (!validTopologyValues.has(config.topology)) {
    throw new RangeError("topology must be a supported ensemble topology.");
  }
}

function assertBoundedNumber(
  name: string,
  value: number,
  bounds: { min: number; max: number },
): void {
  if (!Number.isFinite(value) || value < bounds.min || value > bounds.max) {
    throw new RangeError(`${name} must be a finite number from ${bounds.min} to ${bounds.max}.`);
  }
}

const validTopologyValues = new Set<Topology>([
  "all-to-all",
  "leader-follower",
  "sections",
  "click-track",
]);

/** The live default configuration used by the ensemble-dynamics evaluators. */
export const defaultConfig: EnsembleConfig = {
  musicianCount: 8,
  tempoBpm: 120,
  tempoSpreadBpm: 7,
  couplingStrength: 1.4,
  latencySeconds: 0.018,
  jitterSeconds: 0,
  topology: "all-to-all",
  clickTrackStrength: 0,
};
