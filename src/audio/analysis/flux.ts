/** Pure onset-strength series and onset picking. */

/** One value per frame, so onsets, tempo, and metre can be computed again without the audio. */
export type OnsetSeries = Readonly<{
  sampleRateHz: number;
  frameSize: number;
  hopSize: number;
  /** Summed rise in magnitude since the previous frame. */
  strength: readonly number[];
  /** The same rise as a share of the louder of the two frames. */
  ratio: readonly number[];
  /**
   * Rise in magnitude since the frame before last, which does not overlap this one. Summed over
   * neighbouring frames it no longer depends on where in a frame a note begins, so accents compare.
   */
  accent: readonly number[];
}>;

export type OnsetChange = Readonly<{ strength: number; ratio: number; accent: number }>;

export const defaultOnsetThreshold = 0.35;

// A steady tone or steady noise stays below this share; a new note or click exceeds it.
const minimumOnsetRatio = 0.4;
// A note over sound that rings on adds a smaller share. It still rises far above the frames around it, which noise,
// vibrato and tremolo do not.
const minimumRingingRatio = 0.1;
const minimumRise = 4;
const surroundingSeconds = 0.5;
const minimumOnsetGapSeconds = 0.06;

export function onsetChange(
  currentMagnitudes: ArrayLike<number>,
  previousMagnitudes: ArrayLike<number>,
  earlierMagnitudes: ArrayLike<number> = previousMagnitudes,
): OnsetChange {
  assertComparableSpectra(currentMagnitudes, previousMagnitudes);
  assertComparableSpectra(currentMagnitudes, earlierMagnitudes);
  let strength = 0;
  let accent = 0;
  let currentSum = 0;
  let previousSum = 0;
  for (let bin = 0; bin < currentMagnitudes.length; bin += 1) {
    const current = currentMagnitudes[bin];
    const previous = previousMagnitudes[bin];
    strength += Math.max(0, current - previous);
    accent += Math.max(0, current - earlierMagnitudes[bin]);
    currentSum += current;
    previousSum += previous;
  }
  const louder = Math.max(currentSum, previousSum);
  return { strength, ratio: louder > 0 ? strength / louder : 0, accent };
}

/** Time of the middle of a frame: the energy that raised its flux may lie anywhere in it. */
export function frameCentreSeconds(series: Pick<OnsetSeries, "sampleRateHz" | "frameSize" | "hopSize">, index: number): number {
  return (index * series.hopSize + series.frameSize / 2) / series.sampleRateHz;
}

/** Onsets whose accent reaches `threshold` times the strongest accent in the series. */
export function detectOnsets(series: OnsetSeries, threshold = defaultOnsetThreshold): number[] {
  assertOnsetSeries(series);
  if (!Number.isFinite(threshold) || threshold < 0) throw new RangeError("threshold must be finite and non-negative");
  const { strength, ratio } = series;
  // The strength of one frame depends on where in it a note begins; the accent of neighbouring frames does not.
  const accents = series.accent.map((_, index) => accentAt(series.accent, index));
  const cutoff = threshold * accents.reduce((maximum, value) => Math.max(maximum, value), 0);
  const reach = Math.max(1, Math.round(surroundingSeconds * series.sampleRateHz / series.hopSize));
  const stands = (index: number): boolean => ratio[index] >= minimumOnsetRatio
    || ratio[index] >= minimumRingingRatio && strength[index] >= minimumRise * meanAround(strength, index, reach);
  const onsets: number[] = [];
  for (let index = 1; index < strength.length - 1; index += 1) {
    if (strength[index] <= 0 || strength[index] < strength[index - 1] || strength[index] <= strength[index + 1]) continue;
    if (accents[index] < cutoff || !stands(index)) continue;
    const time = frameCentreSeconds(series, index);
    const last = onsets.at(-1);
    if (last === undefined || time - last >= minimumOnsetGapSeconds) onsets.push(time);
  }
  return onsets;
}

/** A note spreads over neighbouring frames; their sum does not depend on where in a frame it begins. */
export function accentAt(accent: readonly number[], index: number): number {
  return (accent[index - 1] ?? 0) + accent[index] + (accent[index + 1] ?? 0);
}

function meanAround(values: readonly number[], index: number, reach: number): number {
  const around = values.slice(Math.max(0, index - reach), index + reach + 1);
  return around.reduce((sum, value) => sum + value, 0) / around.length;
}

export function assertOnsetSeries(series: OnsetSeries): void {
  if (!Number.isFinite(series.sampleRateHz) || series.sampleRateHz <= 0
    || !Number.isSafeInteger(series.hopSize) || series.hopSize <= 0
    || !Number.isSafeInteger(series.frameSize) || series.frameSize <= 0) {
    throw new RangeError("sampleRateHz, frameSize, and hopSize must be positive");
  }
  if (series.strength.length !== series.ratio.length || series.strength.length !== series.accent.length || !series.strength.every(isFiniteNonNegative)) {
    throw new RangeError("onset strengths must be finite, non-negative, and paired with ratios");
  }
}

function isFiniteNonNegative(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

function assertComparableSpectra(
  currentMagnitudes: ArrayLike<number>,
  previousMagnitudes: ArrayLike<number>,
): void {
  if (currentMagnitudes.length !== previousMagnitudes.length || currentMagnitudes.length === 0) {
    throw new RangeError("current and previous spectra must have the same non-zero length");
  }
  for (let bin = 0; bin < currentMagnitudes.length; bin += 1) {
    if (!isFiniteNonNegative(currentMagnitudes[bin]) || !isFiniteNonNegative(previousMagnitudes[bin])) {
      throw new RangeError("spectral magnitudes must be finite and non-negative");
    }
  }
}
