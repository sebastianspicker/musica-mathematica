import type { Spectrum } from "./spectrum";
import { assertNonEmptyFiniteNumbers, assertPositiveFinite } from "../../shared/numeric/validation";

export type PitchEstimate = Readonly<{
  frequencyHz: number | null;
  confidence: number;
  periodSamples: number | null;
}>;

type PitchOptions = Readonly<{ minimumHz: number; maximumHz: number; threshold: number }>;
type PitchOptionsInput = Readonly<{ minimumHz?: number; maximumHz?: number; threshold?: number }>;

export type LevelFeatures = Readonly<{
  rms: number;
  dbfs: number;
  peak: number;
  clippedSampleRatio: number;
  silent: boolean;
}>;

export type WaveformEnvelopePoint = Readonly<{
  startSample: number;
  endSampleExclusive: number;
  minimum: number;
  maximum: number;
  rms: number;
}>;

export function rootMeanSquare(samples: ArrayLike<number>): number {
  assertNonEmptyFiniteNumbers("samples", samples);
  let sumSquares = 0;
  for (let index = 0; index < samples.length; index += 1) {
    sumSquares += samples[index] * samples[index];
  }
  return Math.sqrt(sumSquares / samples.length);
}

export function amplitudeToDbfs(amplitude: number): number {
  if (!Number.isFinite(amplitude) || amplitude < 0) {
    throw new RangeError("amplitude must be non-negative and finite");
  }
  return amplitude === 0 ? Number.NEGATIVE_INFINITY : 20 * Math.log10(amplitude);
}

export function analyzeLevel(samples: ArrayLike<number>, silenceThresholdDbfs = -60): LevelFeatures {
  const rms = rootMeanSquare(samples);
  let peak = 0;
  let clippedSamples = 0;
  for (let index = 0; index < samples.length; index += 1) {
    const absolute = Math.abs(samples[index]);
    peak = Math.max(peak, absolute);
    if (absolute >= 0.999) clippedSamples += 1;
  }
  const dbfs = amplitudeToDbfs(rms);
  return Object.freeze({
    rms,
    dbfs,
    peak,
    clippedSampleRatio: clippedSamples / samples.length,
    silent: dbfs < silenceThresholdDbfs,
  });
}

/** Minimum, maximum, and RMS of one stretch of samples; it never retains the samples. */
export function envelopePoint(samples: ArrayLike<number>, startSample: number): WaveformEnvelopePoint {
  assertNonEmptyFiniteNumbers("samples", samples);
  let minimum = Number.POSITIVE_INFINITY;
  let maximum = Number.NEGATIVE_INFINITY;
  let sumSquares = 0;
  for (let index = 0; index < samples.length; index += 1) {
    const value = samples[index];
    minimum = Math.min(minimum, value);
    maximum = Math.max(maximum, value);
    sumSquares += value * value;
  }
  return Object.freeze({
    startSample,
    endSampleExclusive: startSample + samples.length,
    minimum,
    maximum,
    rms: Math.sqrt(sumSquares / samples.length),
  });
}

/** Merges neighbouring envelope points until at most `maximumPointCount` remain. */
export function reduceEnvelope(points: readonly WaveformEnvelopePoint[], maximumPointCount: number): WaveformEnvelopePoint[] {
  if (!Number.isSafeInteger(maximumPointCount) || maximumPointCount <= 0) {
    throw new RangeError("maximumPointCount must be a positive safe integer");
  }
  const groupSize = Math.max(1, Math.ceil(points.length / maximumPointCount));
  return Array.from({ length: Math.ceil(points.length / groupSize) }, (_, index) => (
    points.slice(index * groupSize, (index + 1) * groupSize).reduce(mergeEnvelopePoints)
  ));
}

const mergeEnvelopePoints = (left: WaveformEnvelopePoint, right: WaveformEnvelopePoint): WaveformEnvelopePoint => {
  const leftLength = left.endSampleExclusive - left.startSample;
  const rightLength = right.endSampleExclusive - right.startSample;
  return Object.freeze({
    startSample: left.startSample,
    endSampleExclusive: right.endSampleExclusive,
    minimum: Math.min(left.minimum, right.minimum),
    maximum: Math.max(left.maximum, right.maximum),
    rms: Math.sqrt((left.rms ** 2 * leftLength + right.rms ** 2 * rightLength) / (leftLength + rightLength)),
  });
};

/** RMS level in dBFS of each block of samples. */
export function blockLevelsDbfs(samples: ArrayLike<number>, blockSize = 256): number[] {
  assertNonEmptyFiniteNumbers("samples", samples);
  if (!Number.isSafeInteger(blockSize) || blockSize <= 0) {
    throw new RangeError("blockSize must be a positive safe integer");
  }
  const levels: number[] = [];
  for (let start = 0; start < samples.length; start += blockSize) {
    levels.push(blockRmsDbfs(samples, start, Math.min(samples.length, start + blockSize)));
  }
  return levels;
}

/** Low-percentile block level in dBFS; descriptive and uncalibrated. */
export function noiseFloorDbfs(blockLevels: readonly number[], percentile = 0.1): number {
  if (!Number.isFinite(percentile) || percentile < 0 || percentile > 1) {
    throw new RangeError("percentile must be between zero and one");
  }
  if (blockLevels.length === 0) return Number.NEGATIVE_INFINITY;
  const sorted = [...blockLevels].sort((left, right) => left - right);
  return sorted[Math.round((sorted.length - 1) * percentile)];
}

const blockRmsDbfs = (samples: ArrayLike<number>, start: number, end: number): number => {
  let sumSquares = 0;
  for (let index = start; index < end; index += 1) sumSquares += samples[index] * samples[index];
  return amplitudeToDbfs(Math.sqrt(sumSquares / (end - start)));
};

function weightedFrequencyMean(spectrum: Spectrum, weights: ArrayLike<number>): number {
  let weightedSum = 0;
  let total = 0;
  for (let bin = 0; bin < weights.length; bin += 1) {
    weightedSum += spectrum.frequenciesHz[bin] * weights[bin];
    total += weights[bin];
  }
  return total > 0 ? weightedSum / total : 0;
}

/** Bins more than 40 dB below the strongest are left out: a thousand faint ones together would outweigh a clear tone. */
export function spectralCentroidHz(spectrum: Spectrum): number {
  const faintest = spectrum.magnitudes.reduce((strongest, magnitude) => Math.max(strongest, magnitude), 0) / 100;
  return weightedFrequencyMean(spectrum, spectrum.magnitudes.map((magnitude) => (magnitude >= faintest ? magnitude : 0)));
}

export function spectralFlatness(spectrum: Spectrum): number {
  if (spectrum.powers.length === 0) return 0;
  const positive = Array.from(spectrum.powers, (power) => Math.max(power, Number.EPSILON));
  const arithmeticMean = positive.reduce((sum, power) => sum + power, 0) / positive.length;
  if (arithmeticMean <= Number.EPSILON) return 0;
  const geometricMean = Math.exp(positive.reduce((sum, power) => sum + Math.log(power), 0) / positive.length);
  return Math.min(1, geometricMean / arithmeticMean);
}

export function spectralRolloffHz(spectrum: Spectrum, fraction = 0.85): number {
  if (!Number.isFinite(fraction) || fraction <= 0 || fraction > 1) {
    throw new RangeError("fraction must be greater than zero and at most one");
  }
  const totalPower = Array.from(spectrum.powers).reduce((sum, power) => sum + power, 0);
  if (totalPower === 0) return 0;
  const target = totalPower * fraction;
  let cumulative = 0;
  for (let bin = 0; bin < spectrum.powers.length; bin += 1) {
    cumulative += spectrum.powers[bin];
    if (cumulative >= target) return spectrum.frequenciesHz[bin];
  }
  return spectrum.frequenciesHz[spectrum.frequenciesHz.length - 1];
}

/** How closely the samples repeat after one period: 1 is an exact repeat. Null without a period. */
export function periodicity(samples: ArrayLike<number>, periodSamples: number | null): number | null {
  if (periodSamples === null) return null;
  assertPositiveFinite("periodSamples", periodSamples);
  const whole = Math.floor(periodSamples);
  const fraction = periodSamples - whole;
  let product = 0;
  let energy = 0;
  for (let index = 0; index + whole + 1 < samples.length; index += 1) {
    const current = samples[index];
    const later = samples[index + whole] * (1 - fraction) + samples[index + whole + 1] * fraction;
    product += current * later;
    energy += current * current + later * later;
  }
  return energy > 0 ? Math.max(0, Math.min(1, 2 * product / energy)) : null;
}

const minimumChromaHz = 60;
const maximumChromaHz = 5_000;
const minimumPeakShare = 0.01;

type SpectralPeak = Readonly<{ frequencyHz: number; magnitude: number }>;

/** Spectral peaks folded into twelve pitch classes (A4 = 440 Hz); the shares add up to one, or to zero without peaks. */
export function chromaFromSpectrum(spectrum: Spectrum): Float64Array {
  return foldedPeaks(chromaPeaks(spectrum));
}

/** The same without peaks that a lower note explains as its overtones. */
export function noteChromaFromSpectrum(spectrum: Spectrum): Float64Array {
  const peaks = chromaPeaks(spectrum);
  return foldedPeaks(peaks.filter((peak) => !peaks.some((lower) => isOvertone(peak, lower))));
}

const overtoneToleranceCents = 10;

/** An equal-tempered third lies 14 cents from the fifth partial, so real notes of a chord are rarely taken for one. */
function isOvertone(peak: SpectralPeak, lower: SpectralPeak): boolean {
  const multiple = Math.round(peak.frequencyHz / lower.frequencyHz);
  return multiple >= 2 && lower.magnitude >= 0.8 * peak.magnitude
    && Math.abs(1200 * Math.log2(peak.frequencyHz / (multiple * lower.frequencyHz))) <= overtoneToleranceCents;
}

function chromaPeaks({ magnitudes, binWidthHz }: Spectrum): SpectralPeak[] {
  const peaks: SpectralPeak[] = [];
  const floor = minimumPeakShare * magnitudes.reduce((maximum, value) => Math.max(maximum, value), 0);
  for (let bin = 1; bin < magnitudes.length - 1; bin += 1) {
    const magnitude = magnitudes[bin];
    if (magnitude <= floor || magnitude <= magnitudes[bin - 1] || magnitude <= magnitudes[bin + 1]) continue;
    const frequencyHz = (bin + peakOffset(magnitudes, bin)) * binWidthHz;
    if (frequencyHz >= minimumChromaHz && frequencyHz <= maximumChromaHz) peaks.push({ frequencyHz, magnitude });
  }
  return peaks;
}

function foldedPeaks(peaks: readonly SpectralPeak[]): Float64Array {
  const chroma = new Float64Array(12);
  let total = 0;
  for (const { frequencyHz, magnitude } of peaks) {
    const midi = Math.round(69 + 12 * Math.log2(frequencyHz / 440));
    chroma[midi % 12] += magnitude;
    total += magnitude;
  }
  if (total > 0) {
    for (let pitchClass = 0; pitchClass < chroma.length; pitchClass += 1) chroma[pitchClass] /= total;
  }
  return chroma;
}

/** Offset of a peak from its bin centre, from a parabola through the log magnitudes. */
const peakOffset = (magnitudes: Float64Array, bin: number): number => {
  const [before, peak, after] = [bin - 1, bin, bin + 1].map((index) => Math.log(Math.max(magnitudes[index], Number.MIN_VALUE)));
  const curvature = before - 2 * peak + after;
  return curvature < 0 ? (before - after) / (2 * curvature) : 0;
};

/** Monophonic YIN estimate. A null frequency explicitly represents insufficient periodic evidence. */
export function estimatePitchYin(
  samples: ArrayLike<number>,
  sampleRateHz: number,
  options: PitchOptionsInput = {},
): PitchEstimate {
  assertNonEmptyFiniteNumbers("samples", samples);
  const { minimumHz, maximumHz, threshold } = validatePitchOptions(sampleRateHz, options);
  const minimumPeriod = Math.max(2, Math.floor(sampleRateHz / maximumHz));
  const maximumPeriod = Math.min(Math.floor(sampleRateHz / minimumHz), Math.floor(samples.length / 2));
  if (maximumPeriod <= minimumPeriod) return noPitchEstimate();

  const normalizedAt = cumulativeMeanNormalizedDifference(samples);
  // The search starts below the shortest period in range: a higher tone also repeats after two or three of its periods.
  const candidate = findYinCandidate(normalizedAt, 2, maximumPeriod, threshold);
  if (candidate === null || candidate < minimumPeriod) return noPitchEstimate();
  const refinedPeriod = refineYinPeriod(normalizedAt, candidate);
  if (sampleRateHz / refinedPeriod < minimumHz || sampleRateHz / refinedPeriod > maximumHz) return noPitchEstimate();
  const current = normalizedAt(candidate);
  return Object.freeze({
    frequencyHz: sampleRateHz / refinedPeriod,
    confidence: Math.max(0, Math.min(1, 1 - current)),
    periodSamples: refinedPeriod,
  });
}

const validatePitchOptions = (
  sampleRateHz: number,
  options: PitchOptionsInput,
): PitchOptions => {
  assertPositiveFinite("sampleRateHz", sampleRateHz);
  const minimumHz = options.minimumHz ?? 50;
  const maximumHz = options.maximumHz ?? Math.min(4000, 0.45 * sampleRateHz);
  const threshold = options.threshold ?? 0.12;
  if (!isValidPitchRange(minimumHz, maximumHz, sampleRateHz)) {
    throw new RangeError("pitch range must be positive, ordered, and below Nyquist");
  }
  return { minimumHz, maximumHz, threshold };
};

const isValidPitchRange = (minimumHz: number, maximumHz: number, sampleRateHz: number): boolean => [
  minimumHz > 0,
  maximumHz > minimumHz,
  maximumHz < sampleRateHz / 2,
].every(Boolean);

type NormalizedDifference = (period: number) => number;

/** Computes each period only when asked for, because the search usually ends long before the longest one. */
const cumulativeMeanNormalizedDifference = (samples: ArrayLike<number>): NormalizedDifference => {
  const normalized = [1];
  let runningSum = 0;
  return (requestedPeriod) => {
    for (let period = normalized.length; period <= requestedPeriod; period += 1) {
      let difference = 0;
      for (let index = 0; index < samples.length - period; index += 1) {
        const delta = samples[index] - samples[index + period];
        difference += delta * delta;
      }
      runningSum += difference;
      normalized.push(runningSum === 0 ? 1 : (difference * period) / runningSum);
    }
    return normalized[requestedPeriod];
  };
};

const findYinCandidate = (
  normalizedAt: NormalizedDifference,
  minimumPeriod: number,
  maximumPeriod: number,
  threshold: number,
): number | null => {
  for (let period = minimumPeriod; period <= maximumPeriod; period += 1) {
    if (normalizedAt(period) >= threshold) continue;
    let candidate = period;
    while (candidate < maximumPeriod && normalizedAt(candidate + 1) < normalizedAt(candidate)) candidate += 1;
    return candidate;
  }
  return null;
};

const refineYinPeriod = (
  normalizedAt: NormalizedDifference,
  candidate: number,
): number => {
  const previous = normalizedAt(candidate - 1);
  const current = normalizedAt(candidate);
  const next = normalizedAt(candidate + 1);
  // At an end of the range the lowest value may lie outside it; then the slope points there.
  if (next < current) return candidate + 1;
  const denominator = 2 * (2 * current - previous - next);
  return denominator === 0 ? candidate : candidate + (next - previous) / denominator;
};

export const noPitchEstimate = (): PitchEstimate => {
  return Object.freeze({ frequencyHz: null, confidence: 0, periodSamples: null });
};
