import {
  beatingRateHz,
  centsToRatio,
  edoStepsToRatio,
  fifthCycleGapCents,
  harmonicAmplitudes,
  nearestEdoSteps,
  pairwiseRoughness,
  partialCoincidence,
  ratioToCents,
  reduceRatio,
} from "./model";
import { axes, readNumber, observable, result } from "../support/evaluation";
import type { EvaluationOutput, FactorValue } from "../../curriculum/contracts";

type Factors = Readonly<Record<string, FactorValue>>;

const intervalNames = [
  "unison", "minor second", "major second", "minor third", "major third", "fourth",
  "tritone", "fifth", "minor sixth", "major sixth", "minor seventh", "major seventh",
] as const;

/** A number as learners read it, with a real minus sign. */
export const numberText = (value: number, precision: number): string => value.toFixed(precision).replace("-", "−");
/** Hides the rounding error of a value that is exactly zero. */
const snapToZero = (value: number): number => (Math.abs(value) < 1e-9 ? 0 : value);

/** The chosen ratio in lowest terms, its size, and the frequency it leads to. */
export function ratioInterval(factors: Factors) {
  const ratio = reduceRatio(Math.round(readNumber(factors, "numerator")), Math.round(readNumber(factors, "denominator")));
  const referenceHz = readNumber(factors, "referenceHz");
  const value = ratio.upper / ratio.lower;
  return { ratio, name: `${ratio.upper}:${ratio.lower}`, value, cents: ratioToCents(value), referenceHz, targetHz: referenceHz * value };
}

/** One octave, extended to the whole octaves that contain the target. */
export function octaveRange(cents: number): Readonly<{ min: number; max: number }> {
  return { min: Math.min(0, Math.floor(cents / 1200) * 1200), max: Math.max(1200, Math.ceil(cents / 1200) * 1200) };
}

/** Positions in cents of all steps of an equal division inside a range of whole octaves. */
export function edoGrid(divisions: number, range: Readonly<{ min: number; max: number }>): number[] {
  const first = Math.round((range.min * divisions) / 1200);
  const last = Math.round((range.max * divisions) / 1200);
  return Array.from({ length: last - first + 1 }, (_, index) => ((first + index) * 1200) / divisions);
}

/** Names the closest piano interval and the distance from it, for example "fifth, 1.96 cents above 12-EDO". */
export function nearestNote(cents: number): string {
  const semitones = Math.round(cents / 100);
  const octaves = Math.floor(Math.abs(semitones) / 12);
  const rest = Math.abs(semitones) % 12;
  const parts = [
    ...(octaves > 0 ? [octaves === 1 ? "octave" : `${octaves} octaves`] : []),
    ...(rest > 0 || octaves === 0 ? [intervalNames[rest]] : []),
  ];
  const offset = snapToZero(cents - semitones * 100);
  const distance = offset === 0 ? "exactly on 12-EDO" : `${Math.abs(offset).toFixed(2)} cents ${offset > 0 ? "above" : "below"} 12-EDO`;
  return `${parts.join(" + ")}${semitones < 0 ? " down" : ""}, ${distance}`;
}

export function evaluateRatiosLogsCents(factors: Factors): EvaluationOutput {
  const { name, cents, referenceHz, targetHz } = ratioInterval(factors);
  return result({
    headline: "Size of the interval",
    result: `${name} = ${numberText(cents, 2)} cents`,
    observables: [
      observable({ id: "cents", label: "Interval size", value: cents, unit: "cents", claimId: "math.identity", precision: 2 }),
      observable({ id: "targetFrequency", label: "Target frequency", value: targetHz, unit: "Hz", claimId: "math.identity", precision: 2 }),
      observable({ id: "reducedRatio", label: "Ratio in lowest terms", value: name, unit: null, claimId: "math.identity" }),
      observable({ id: "nearestNote", label: "Nearest piano interval", value: nearestNote(cents), unit: null, claimId: "math.identity" }),
    ],
    trace: [
      ...edoGrid(12, octaveRange(cents)).map((position) => ({ x: position, y: referenceHz * centsToRatio(position), series: "12-EDO steps" })),
      { x: cents, y: targetHz, series: "Chosen ratio" },
    ],
    visualKind: "pitch",
    annotation: "12-EDO is the usual piano tuning, with twelve equal steps in an octave. The arithmetic says nothing about note spelling, harmonic function or which tuning sounds better.",
    traceAxes: axes("Interval above the reference", "cents", "Frequency", "Hz"),
  });
}

/** The nearest step of an equal division to the chosen ratio, with its error and beating. */
export function temperedInterval(factors: Factors) {
  const pure = ratioInterval(factors);
  const divisions = Math.round(readNumber(factors, "divisions"));
  const steps = nearestEdoSteps(pure.value, divisions);
  const temperedRatio = edoStepsToRatio(steps, divisions);
  const temperedCents = (steps * 1200) / divisions;
  return {
    ...pure,
    divisions,
    steps,
    temperedCents,
    temperedHz: pure.referenceHz * temperedRatio,
    error: snapToZero(temperedCents - pure.cents),
    beating: snapToZero(beatingRateHz(pure.ratio, pure.referenceHz, temperedRatio)),
  };
}

/** Says how the tempered interval misses the pure one, for example "1.96 cents flat of 3:2". */
export function errorText(error: number, name: string): string {
  return error === 0 ? `exactly ${name}` : `${Math.abs(error).toFixed(2)} cents ${error > 0 ? "sharp" : "flat"} of ${name}`;
}

function fifthCycleText(divisions: number): string {
  const gap = fifthCycleGapCents(divisions);
  if (gap === 0) return "12 fifths make exactly 7 octaves";
  return gap > 0 ? `12 fifths pass 7 octaves by ${gap.toFixed(2)} cents` : `12 fifths fall ${(-gap).toFixed(2)} cents short of 7 octaves`;
}

export function evaluateTemperamentsAndCommas(factors: Factors): EvaluationOutput {
  const { ratio, name, cents, referenceHz, targetHz, divisions, steps, temperedCents, temperedHz, error, beating } = temperedInterval(factors);
  return result({
    headline: "Nearest equal step",
    result: `${numberText(steps, 0)} ${Math.abs(steps) === 1 ? "step" : "steps"} of ${divisions}-EDO, ${errorText(error, name)}`,
    observables: [
      observable({ id: "centsError", label: "Error of the nearest step (+ sharp, − flat)", value: error, unit: "cents", claimId: "math.identity", precision: 2 }),
      observable({ id: "beating", label: "Beats between the first shared partials", value: beating, unit: "Hz", claimId: "heuristic.transparent", precision: 2 }),
      observable({ id: "steps", label: "Nearest step", value: steps, unit: null, claimId: "math.identity", precision: 0 }),
      observable({ id: "commaClosure", label: "Cycle of fifths in this division", value: fifthCycleText(divisions), unit: null, claimId: "math.identity" }),
    ],
    trace: [
      ...edoGrid(divisions, octaveRange(cents)).map((position) => ({ x: position, y: referenceHz * centsToRatio(position), series: `${divisions}-EDO steps` })),
      { x: cents, y: targetHz, series: "Pure interval" },
      { x: temperedCents, y: temperedHz, series: "Nearest step" },
    ],
    visualKind: "pitch",
    annotation: `Harmonic ${ratio.upper} of the reference beats with harmonic ${ratio.lower} of the other tone, so both must be loud enough to hear. A comma is the small gap left when pure intervals do not close: twelve pure fifths pass seven octaves by 23.46 cents.`,
    traceAxes: axes("Interval above the reference", "cents", "Frequency", "Hz"),
  });
}

/** Fundamental of the lower tone; roughness depends on the register, so it has to be fixed. */
const lowerHz = 220;

/** Two tones with the same spectrum, and how their partials meet. */
export function dyad(factors: Factors) {
  const cents = readNumber(factors, "intervalCents");
  const ratio = centsToRatio(cents);
  const amplitudes = harmonicAmplitudes(Math.round(readNumber(factors, "partialCount")), readNumber(factors, "rolloff"));
  const partials = (fundamentalHz: number) => amplitudes.map((amplitude, index) => ({ frequencyHz: (index + 1) * fundamentalHz, amplitude }));
  return {
    cents,
    ratio,
    lower: partials(lowerHz),
    upper: partials(lowerHz * ratio),
    coincidencePercent: (100 * partialCoincidence(amplitudes, ratio)) / partialCoincidence(amplitudes, 1),
    roughness: pairwiseRoughness(amplitudes, ratio, lowerHz),
  };
}

export function evaluateTimbreChangesConsonance(factors: Factors): EvaluationOutput {
  const { ratio, lower, upper, coincidencePercent, roughness } = dyad(factors);
  return result({
    headline: "How the partials meet",
    result: `${coincidencePercent.toFixed(1)}% coincidence, roughness ${roughness.toFixed(3)}`,
    observables: [
      observable({ id: "coincidence", label: "Coincidence, compared with unison", value: coincidencePercent, unit: "%", claimId: "heuristic.transparent", precision: 1 }),
      observable({ id: "roughness", label: "Roughness between the tones", value: roughness, unit: null, claimId: "heuristic.transparent", precision: 3 }),
      observable({ id: "ratio", label: "Ratio of the fundamentals", value: ratio, unit: null, claimId: "math.identity", precision: 4 }),
    ],
    trace: [
      ...lower.map((partial) => ({ x: partial.frequencyHz, y: partial.amplitude, series: "Lower tone" })),
      ...upper.map((partial) => ({ x: partial.frequencyHz, y: partial.amplitude, series: "Upper tone" })),
    ],
    visualKind: "spectrum",
    annotation: `The lower tone is fixed at ${lowerHz} Hz, and both tones have the same purely harmonic spectrum. The two numbers compare settings of this model; they do not measure consonance or preference.`,
    traceAxes: axes("Frequency", "Hz", "Relative amplitude", null),
  });
}
