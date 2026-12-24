import { createSeededRandom } from "../../shared/numeric/random";
import { assertNonEmptyFiniteNumbers, assertPositiveInteger } from "../../shared/numeric/validation";

export type DistributionSummary = Readonly<{
  count: number;
  mean: number;
  median: number;
  standardDeviation: number;
  firstQuartile: number;
  thirdQuartile: number;
  interquartileRange: number;
}>;

export type MeanInterval = Readonly<{
  mean: number;
  tFactor: number;
  lower: number;
  upper: number;
}>;

export type AlignmentDescription = Readonly<{
  pairedEventCount: number;
  signedDifferences: readonly number[];
  medianDifference: number;
  firstQuartile: number;
  thirdQuartile: number;
  interquartileRange: number;
  direction: "observed-earlier" | "centered" | "observed-later";
  unit: string;
  calibration: "uncalibrated";
}>;

type AlignmentDirection = AlignmentDescription["direction"];

export type TempoRecovery = Readonly<{
  onsetCount: number;
  intervalsSeconds: readonly number[];
  medianIntervalSeconds: number;
  intervalIqrSeconds: number;
  estimatedBpm: number;
  label: "tempo hypothesis";
}>;

/** Linear-interpolated sample quantile (the common type-7 definition). */
export function quantile(values: readonly number[], probability: number): number {
  assertNonEmptyFiniteNumbers("values", values);
  if (!Number.isFinite(probability) || probability < 0 || probability > 1) {
    throw new RangeError("probability must be between zero and one");
  }
  const sorted = [...values].sort((left, right) => left - right);
  if (sorted.length === 1) return sorted[0];
  const position = (sorted.length - 1) * probability;
  const lower = Math.floor(position);
  const fraction = position - lower;
  return sorted[lower] + fraction * (sorted[Math.min(lower + 1, sorted.length - 1)] - sorted[lower]);
}

export function median(values: readonly number[]): number {
  return quantile(values, 0.5);
}

export function summarizeDistribution(values: readonly number[]): DistributionSummary {
  assertNonEmptyFiniteNumbers("values", values);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.length > 1
    ? values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1)
    : 0;
  const standardDeviation = Math.sqrt(variance);
  const firstQuartile = quantile(values, 0.25);
  const thirdQuartile = quantile(values, 0.75);
  return Object.freeze({
    count: values.length,
    mean,
    median: median(values),
    standardDeviation,
    firstQuartile,
    thirdQuartile,
    interquartileRange: thirdQuartile - firstQuartile,
  });
}

/** Two-sided 95% points of Student's t for 1 to 30 degrees of freedom. */
const t95 = [
  12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228,
  2.201, 2.179, 2.160, 2.145, 2.131, 2.120, 2.110, 2.101, 2.093, 2.086,
  2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042,
] as const;

/** Factor for a 95% interval of a mean; beyond the table, the usual expansion around the normal value, good to three decimals. */
export function studentT95(degreesOfFreedom: number): number {
  assertPositiveInteger("degreesOfFreedom", degreesOfFreedom);
  return t95.at(degreesOfFreedom - 1) ?? 1.959964 + 2.37228 / degreesOfFreedom + 2.8224 / degreesOfFreedom ** 2;
}

/** 95% interval of the mean from Student's t. One value has no spread, so it has no interval. */
export function meanInterval95(values: readonly number[]): MeanInterval {
  if (values.length < 2) throw new RangeError("at least two values are required for an interval");
  const { mean, standardDeviation } = summarizeDistribution(values);
  const tFactor = studentT95(values.length - 1);
  const margin = tFactor * standardDeviation / Math.sqrt(values.length);
  return Object.freeze({ mean, tFactor, lower: mean - margin, upper: mean + margin });
}

function assertPairedEventCounts(
  observedEvents: readonly number[],
  referenceEvents: readonly number[],
): void {
  if (observedEvents.length !== referenceEvents.length) {
    throw new RangeError("observedEvents and referenceEvents must contain the same number of paired events");
  }
}

const centeredToleranceFor = (
  options: Readonly<{ unit?: string; centeredTolerance?: number }>,
): number => {
  const tolerance = options.centeredTolerance ?? 1e-9;
  if (!Number.isFinite(tolerance) || tolerance < 0) {
    throw new RangeError("centeredTolerance must be non-negative and finite");
  }
  return tolerance;
};

const alignmentDirection = (medianDifference: number, centeredTolerance: number): AlignmentDirection => {
  if (Math.abs(medianDifference) <= centeredTolerance) return "centered";
  if (medianDifference < 0) return "observed-earlier";
  return "observed-later";
};

/**
 * Summarizes paired signed differences. It deliberately exposes no score,
 * grade, accuracy class, or better/worse label.
 */
export function describeEventAlignment(
  observedEvents: readonly number[],
  referenceEvents: readonly number[],
  options: Readonly<{ unit?: string; centeredTolerance?: number }> = {},
): AlignmentDescription {
  assertNonEmptyFiniteNumbers("observedEvents", observedEvents);
  assertNonEmptyFiniteNumbers("referenceEvents", referenceEvents);
  assertPairedEventCounts(observedEvents, referenceEvents);
  const centeredTolerance = centeredToleranceFor(options);
  const signedDifferences = observedEvents.map((observed, index) => observed - referenceEvents[index]);
  const summary = summarizeDistribution(signedDifferences);
  const direction = alignmentDirection(summary.median, centeredTolerance);
  const unit = options.unit ?? "seconds";
  return Object.freeze({
    pairedEventCount: signedDifferences.length,
    signedDifferences: Object.freeze(signedDifferences),
    medianDifference: summary.median,
    firstQuartile: summary.firstQuartile,
    thirdQuartile: summary.thirdQuartile,
    interquartileRange: summary.interquartileRange,
    direction,
    unit,
    calibration: "uncalibrated",
  });
}

/** Median inter-onset-interval estimator; results remain tempo hypotheses. */
export function recoverTempoFromOnsets(onsetsSeconds: readonly number[]): TempoRecovery {
  assertNonEmptyFiniteNumbers("onsetsSeconds", onsetsSeconds);
  if (onsetsSeconds.length < 2) throw new RangeError("at least two onsets are required");
  const intervalsSeconds = onsetsSeconds.slice(1).map((onset, index) => onset - onsetsSeconds[index]);
  if (intervalsSeconds.some((interval) => interval <= 0)) {
    throw new RangeError("onsetsSeconds must be strictly increasing");
  }
  const medianIntervalSeconds = median(intervalsSeconds);
  const firstQuartile = quantile(intervalsSeconds, 0.25);
  const thirdQuartile = quantile(intervalsSeconds, 0.75);
  return Object.freeze({
    onsetCount: onsetsSeconds.length,
    intervalsSeconds: Object.freeze(intervalsSeconds),
    medianIntervalSeconds,
    intervalIqrSeconds: thirdQuartile - firstQuartile,
    estimatedBpm: 60 / medianIntervalSeconds,
    label: "tempo hypothesis" as const,
  });
}

/** Reproducible centered uniform fixture for teaching uncertainty, never hidden randomness. */
export function deterministicCenteredSample(
  center: number,
  halfWidth: number,
  count: number,
  seed: number,
): number[] {
  if (!Number.isFinite(center)) throw new RangeError("center must be finite");
  if (!Number.isFinite(halfWidth) || halfWidth < 0) throw new RangeError("halfWidth must be non-negative and finite");
  if (!Number.isSafeInteger(count) || count <= 0) throw new RangeError("count must be a positive safe integer");
  if (!Number.isSafeInteger(seed)) throw new RangeError("seed must be a safe integer");
  const random = createSeededRandom(seed);
  return Array.from({ length: count }, () => center + (random() * 2 - 1) * halfWidth);
}

/** Reproducible onset fixture with bounded displacement around an isochronous grid. */
export function syntheticOnsets(
  tempoBpm: number,
  jitterSeconds: number,
  count: number,
  seed: number,
): number[] {
  if (!Number.isFinite(tempoBpm) || tempoBpm <= 0) throw new RangeError("tempoBpm must be positive and finite");
  if (!Number.isFinite(jitterSeconds) || jitterSeconds < 0) {
    throw new RangeError("jitterSeconds must be non-negative and finite");
  }
  if (!Number.isSafeInteger(count) || count < 2) throw new RangeError("count must be an integer of at least two");
  const beatSeconds = 60 / tempoBpm;
  if (jitterSeconds * 2 >= beatSeconds) {
    throw new RangeError("jitterSeconds must be less than half the beat duration so onsets stay ordered");
  }
  const displacement = deterministicCenteredSample(0, jitterSeconds, count, seed);
  const origin = displacement[0];
  return displacement.map((offset, index) => index * beatSeconds + offset - origin);
}
