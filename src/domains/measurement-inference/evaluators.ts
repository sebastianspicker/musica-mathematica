import type { EvaluationOutput, FactorValue } from "../../curriculum/contracts";
import {
  axes,
  readNumber,
  observable,
  result,
  SYNTHETIC_PROVENANCE,
} from "../support/evaluation";
import {
  describeEventAlignment,
  deterministicCenteredSample,
  meanInterval95,
  quantile,
  recoverTempoFromOnsets,
  syntheticOnsets,
} from "./model";

type Factors = Readonly<Record<string, FactorValue>>;

/** Rounds to `digits` and turns −0 into 0, so rounding noise is neither printed nor drawn. */
const rounded = (value: number, digits: number): number => Number(value.toFixed(digits)) || 0;

/** Prints a number with a real minus sign, and with a plus sign when `plus` is set and it is above zero. */
export function printed(value: number, digits: number, plus = false): string {
  const shown = rounded(value, digits);
  const sign = shown < 0 ? "−" : plus && shown > 0 ? "+" : "";
  return `${sign}${Math.abs(shown).toFixed(digits)}`;
}

/** Values drawn around a known centre, with the 95% interval of their mean. */
export function sampleSummary(factors: Factors) {
  const trueValue = readNumber(factors, "trueValue");
  const noise = readNumber(factors, "noise");
  const values = deterministicCenteredSample(trueValue, noise, Math.round(readNumber(factors, "sampleCount")), Math.round(readNumber(factors, "seed")));
  const interval = meanInterval95(values);
  return { trueValue, noise, values, ...interval, containsTrue: interval.lower <= trueValue && trueValue <= interval.upper };
}

export function evaluateUncertainty(factors: Factors): EvaluationOutput {
  const { values, mean, lower, upper, tFactor, containsTrue } = sampleSummary(factors);
  const interval = `${printed(lower, 2)} to ${printed(upper, 2)}`;
  return result({
    headline: "Mean with its 95% interval",
    result: `${printed(mean, 2)} units, 95% interval ${interval}`,
    observables: [
      observable({ id: "mean", label: "Mean", value: rounded(mean, 2), unit: "units", precision: 2, aggregation: "distribution" }),
      observable({ id: "interval", label: "95% interval", value: interval, unit: "units", claimId: "heuristic.transparent", aggregation: "distribution" }),
      observable({ id: "intervalWidth", label: "Width of the interval", value: upper - lower, unit: "units", claimId: "heuristic.transparent", precision: 2, aggregation: "distribution" }),
      observable({ id: "tFactor", label: "Factor t", value: tFactor, unit: null, claimId: "heuristic.transparent", precision: 3 }),
      observable({ id: "containsTrue", label: "Interval contains the generating value", value: containsTrue ? "yes" : "no", unit: null }),
    ],
    trace: values.map((value, index) => ({ x: index + 1, y: value, series: "Values" })),
    visualKind: "measurement",
    annotation: "Over many samples, about 95 in 100 such intervals contain the generating value; a single one either does or does not. The formula assumes independent values from a bell-shaped distribution, while these are spread evenly within the noise range.",
    traceAxes: axes("Value number", null, "Value", "units"),
    provenance: SYNTHETIC_PROVENANCE,
  });
}

/** Onsets made from a known tempo, their gaps in milliseconds, and the tempo read back from the median gap. */
export function tempoRecovery(factors: Factors) {
  const tempo = readNumber(factors, "tempoBpm");
  const jitterMs = readNumber(factors, "jitterMs");
  const onsets = syntheticOnsets(tempo, jitterMs / 1000, Math.round(readNumber(factors, "sampleCount")), Math.round(readNumber(factors, "seed")));
  const recovery = recoverTempoFromOnsets(onsets);
  const intervalsMs = recovery.intervalsSeconds.map((interval) => rounded(interval * 1000, 6));
  return {
    tempo,
    jitterMs,
    onsets,
    intervalsMs,
    beatMs: 60_000 / tempo,
    medianMs: quantile(intervalsMs, 0.5),
    lowerMs: quantile(intervalsMs, 0.25),
    upperMs: quantile(intervalsMs, 0.75),
    recovered: recovery.estimatedBpm,
    error: rounded(recovery.estimatedBpm - tempo, 2),
  };
}

export function evaluateParameterRecovery(factors: Factors): EvaluationOutput {
  const { tempo, intervalsMs, lowerMs, upperMs, recovered, error } = tempoRecovery(factors);
  return result({
    headline: "Tempo read back from the onsets",
    result: `${recovered.toFixed(2)} BPM, made at ${tempo} BPM`,
    observables: [
      observable({ id: "recovered", label: "Recovered tempo", value: recovered, unit: "BPM", precision: 2, aggregation: "distribution" }),
      observable({ id: "error", label: "Recovered minus generating tempo", value: error, unit: "BPM", precision: 2 }),
      observable({ id: "intervalIqr", label: "Width of the middle half of the gaps", value: upperMs - lowerMs, unit: "ms", precision: 1, aggregation: "distribution" }),
    ],
    trace: intervalsMs.map((value, index) => ({ x: index + 1, y: value, series: "Gaps between onsets" })),
    visualKind: "measurement",
    annotation: "The error is visible only because the tempo is known. The made-up onsets have no missing beats, no subdivisions and no tempo change, and any of these could mislead the median.",
    traceAxes: axes("Gap number", null, "Gap between onsets", "ms"),
    provenance: SYNTHETIC_PROVENANCE,
  });
}

/** A median this close to the reference is described as together. */
const togetherMs = 1;

/** Signed differences between paired events, in milliseconds; positive means later than the reference. */
export function eventComparison(factors: Factors) {
  const offset = readNumber(factors, "offsetMs");
  const spread = readNumber(factors, "spreadMs");
  const count = Math.round(readNumber(factors, "eventCount"));
  const differences = deterministicCenteredSample(offset, spread, count, Math.round(readNumber(factors, "seed")));
  const summary = describeEventAlignment(differences, Array<number>(count).fill(0), { unit: "ms", centeredTolerance: togetherMs });
  return { offset, spread, differences, median: summary.medianDifference, lower: summary.firstQuartile, upper: summary.thirdQuartile, direction: summary.direction };
}

export function evaluateDescriptiveComparison(factors: Factors): EvaluationOutput {
  const { differences, median, lower, upper, direction } = eventComparison(factors);
  const middleHalf = `${printed(lower, 1, true)} to ${printed(upper, 1, true)}`;
  const place = direction === "centered"
    ? `The median is within ${togetherMs} ms of the reference`
    : `The median is ${printed(Math.abs(median), 1)} ms ${direction === "observed-later" ? "later" : "earlier"} than the reference`;
  const spreadOverZero = lower <= 0 && upper >= 0
    ? "the middle half includes zero"
    : `the whole middle half is ${lower > 0 ? "later" : "earlier"}`;
  return result({
    headline: "Timing against the reference",
    result: `Median ${printed(median, 1, true)} ms, middle half ${middleHalf} ms`,
    observables: [
      observable({ id: "median", label: "Median difference", value: rounded(median, 1), unit: "ms", precision: 1, aggregation: "distribution" }),
      observable({ id: "iqr", label: "Interquartile range", value: upper - lower, unit: "ms", precision: 1, aggregation: "distribution" }),
      observable({ id: "middleHalf", label: "Middle half", value: middleHalf, unit: "ms", aggregation: "distribution" }),
      observable({ id: "direction", label: "In words", value: `${place}; ${spreadOverZero}.`, unit: null }),
    ],
    trace: differences.map((value, index) => ({ x: index + 1, y: value, series: "Differences" })),
    visualKind: "measurement",
    annotation: `Positive means later than the reference, and a median within ${togetherMs} ms counts as together. The numbers say where events fall, not whether that is good, intended or audible.`,
    traceAxes: axes("Event pair", null, "Difference", "ms"),
    provenance: SYNTHETIC_PROVENANCE,
  });
}
