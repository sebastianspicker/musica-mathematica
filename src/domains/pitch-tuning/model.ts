import { assertPositiveFinite, assertPositiveInteger } from "../../shared/numeric/validation";

export function ratioToCents(ratio: number): number {
  assertPositiveFinite("ratio", ratio);
  return 1200 * Math.log2(ratio);
}

export function centsToRatio(cents: number): number {
  if (!Number.isFinite(cents)) {
    throw new RangeError("cents must be finite");
  }
  return 2 ** (cents / 1200);
}

export function edoStepsToRatio(steps: number, divisionsPerOctave: number): number {
  if (!Number.isFinite(steps)) {
    throw new RangeError("steps must be finite");
  }
  assertPositiveInteger("divisionsPerOctave", divisionsPerOctave);
  return 2 ** (steps / divisionsPerOctave);
}

export function nearestEdoSteps(ratio: number, divisionsPerOctave: number): number {
  assertPositiveFinite("ratio", ratio);
  assertPositiveInteger("divisionsPerOctave", divisionsPerOctave);
  return Math.round(divisionsPerOctave * Math.log2(ratio));
}

export type ReducedRatio = Readonly<{ upper: number; lower: number }>;

/** Lowest terms of a ratio of two positive integers, for example 6:4 as 3:2. */
export function reduceRatio(numerator: number, denominator: number): ReducedRatio {
  assertPositiveInteger("numerator", numerator);
  assertPositiveInteger("denominator", denominator);
  let divisor = numerator;
  let rest = denominator;
  while (rest !== 0) [divisor, rest] = [rest, divisor % rest];
  return { upper: numerator / divisor, lower: denominator / divisor };
}

/**
 * Beats between the first partials that a pure upper:lower interval shares: harmonic `upper` of the
 * reference against harmonic `lower` of the tempered tone.
 */
export function beatingRateHz(ratio: ReducedRatio, referenceHz: number, temperedRatio: number): number {
  assertPositiveFinite("referenceHz", referenceHz);
  assertPositiveFinite("temperedRatio", temperedRatio);
  return Math.abs(ratio.upper * referenceHz - ratio.lower * referenceHz * temperedRatio);
}

/** How far twelve of the division's best fifths pass (positive) or miss (negative) seven octaves, in cents. */
export function fifthCycleGapCents(divisionsPerOctave: number): number {
  return ((12 * nearestEdoSteps(3 / 2, divisionsPerOctave) - 7 * divisionsPerOctave) * 1200) / divisionsPerOctave;
}

/** Amplitudes 1 / k^rolloff of the first `partialCount` harmonics. */
export function harmonicAmplitudes(partialCount: number, rolloff: number): number[] {
  assertPositiveInteger("partialCount", partialCount);
  return Array.from({ length: partialCount }, (_, index) => 1 / (index + 1) ** rolloff);
}

/** Summed products of the partials of both tones; a pair c cents apart counts with exp(-(c / 15)^2). */
export function partialCoincidence(amplitudes: readonly number[], ratio: number): number {
  return sumOverPairs(amplitudes, (lower, upper, lowerAmplitude, upperAmplitude) => (
    lowerAmplitude * upperAmplitude * Math.exp(-((ratioToCents((upper * ratio) / lower) / 15) ** 2))
  ));
}

/** Sethares' fit of the Plomp-Levelt roughness curve, summed over pairs with one partial from each tone. */
export function pairwiseRoughness(amplitudes: readonly number[], ratio: number, lowerHz: number): number {
  assertPositiveFinite("lowerHz", lowerHz);
  return sumOverPairs(amplitudes, (lower, upper, lowerAmplitude, upperAmplitude) => {
    const first = lower * lowerHz;
    const second = upper * ratio * lowerHz;
    const x = (0.24 * Math.abs(second - first)) / (0.021 * Math.min(first, second) + 19);
    return Math.min(lowerAmplitude, upperAmplitude) * (Math.exp(-3.5 * x) - Math.exp(-5.75 * x));
  });
}

function sumOverPairs(
  amplitudes: readonly number[],
  term: (lower: number, upper: number, lowerAmplitude: number, upperAmplitude: number) => number,
): number {
  return amplitudes.reduce((total, lowerAmplitude, lower) => (
    total + amplitudes.reduce((sum, upperAmplitude, upper) => sum + term(lower + 1, upper + 1, lowerAmplitude, upperAmplitude), 0)
  ), 0);
}
