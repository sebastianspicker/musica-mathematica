/** Pure ranking of temporal and harmonic hypotheses. */
import { scoreChords } from "../../shared/harmony/chroma";
import { accentAt } from "./flux";

export type TempoHypothesis = Readonly<{
  bpm: number;
  /** Share of the listed candidates' summed scores. */
  confidence: number;
  /** Beat length in frames; usually not a whole number. */
  lagFrames: number;
  label: "tempo hypothesis";
}>;

export type MeterHypothesis = Readonly<{
  beatsPerBar: number;
  /** How far the downbeats stand out from the other beats: 0 is not at all, 1 is completely. */
  confidence: number;
  label: "meter hypothesis";
}>;

export type ChordHypothesis = Readonly<{
  rootPitchClass: number | null;
  quality: "major" | "minor" | "no-chord";
  /** Template match: the cosine similarity between the chroma and the chord template. */
  confidence: number;
  label: string;
}>;

type ScoredLag = Readonly<{ lag: number; score: number }>;
type TempoOptions = Readonly<{ minimumBpm?: number; maximumBpm?: number; limit?: number }>;
type ValidatedTempoOptions = Readonly<{ minimumBpm: number; maximumBpm: number; limit: number }>;

function normalizeScores<T extends { score: number }>(items: readonly T[]): Array<T & { confidence: number }> {
  const positiveTotal = items.reduce((sum, item) => sum + Math.max(0, item.score), 0);
  return items.map((item) => ({
    ...item,
    confidence: positiveTotal > 0 ? Math.max(0, item.score) / positiveTotal : 0,
  }));
}

function isFiniteNonNegative(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

function hasValidTempoTiming(sampleRateHz: number, hopSize: number): boolean {
  return isPositiveFinite(sampleRateHz) && isPositiveSafeInteger(hopSize);
}

function hasValidTempoBounds(minimumBpm: number, maximumBpm: number, limit: number): boolean {
  return minimumBpm > 0 && maximumBpm > minimumBpm && isPositiveSafeInteger(limit);
}

function isPositiveFinite(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function isPositiveSafeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

const scoreTempoLag = (centered: readonly number[], lag: number): number => {
  let numerator = 0;
  let leftEnergy = 0;
  let rightEnergy = 0;
  for (let index = lag; index < centered.length; index += 1) {
    const left = centered[index];
    const right = centered[index - lag];
    numerator += left * right;
    leftEnergy += left * left;
    rightEnergy += right * right;
  }
  return leftEnergy > 0 && rightEnergy > 0 ? numerator / Math.sqrt(leftEnergy * rightEnergy) : 0;
};

/** Peak position between frames, from a parabola through the peak and its two neighbours. */
const refinePeak = (lag: number, before: number, peak: number, after: number): ScoredLag => {
  const curvature = before - 2 * peak + after;
  if (curvature >= 0) return { lag, score: peak };
  const offset = (before - after) / (2 * curvature);
  return { lag: lag + offset, score: peak - (before - after) * offset / 4 };
};

// Listeners tend to hear moderate tempi, so a beat near 120 BPM outranks its double and its half.
const moderateTempoWeight = (bpm: number): number => Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.9) ** 2);

const rankTempoLags = (centered: readonly number[], framesPerMinute: number, options: ValidatedTempoOptions): ScoredLag[] => {
  // One lag beyond each end shows whether a value at the edge is a real peak.
  const firstLag = Math.max(1, Math.ceil(framesPerMinute / options.maximumBpm) - 1);
  const lastLag = Math.min(centered.length - 2, Math.floor(framesPerMinute / options.minimumBpm) + 1);
  const scores = new Map<number, number>();
  for (let lag = firstLag; lag <= lastLag; lag += 1) scores.set(lag, scoreTempoLag(centered, lag));
  const peaks: ScoredLag[] = [];
  for (let lag = firstLag + 1; lag < lastLag; lag += 1) {
    const [before, peak, after] = [scores.get(lag - 1)!, scores.get(lag)!, scores.get(lag + 1)!];
    if (peak <= 0 || peak < before || peak < after) continue;
    const refined = refinePeak(lag, before, peak, after);
    peaks.push({ lag: refined.lag, score: refined.score * moderateTempoWeight(framesPerMinute / refined.lag) });
  }
  return peaks.sort((left, right) => right.score - left.score || left.lag - right.lag).slice(0, options.limit);
};

function validateTempoInputs(accents: readonly number[], sampleRateHz: number, hopSize: number, options: TempoOptions): ValidatedTempoOptions {
  if (!accents.every(isFiniteNonNegative)) {
    throw new RangeError("onset accents must be finite and non-negative");
  }
  if (!hasValidTempoTiming(sampleRateHz, hopSize)) {
    throw new RangeError("sampleRateHz and hopSize must be positive");
  }
  const { minimumBpm, maximumBpm, limit } = resolveTempoOptions(options);
  if (!hasValidTempoBounds(minimumBpm, maximumBpm, limit)) {
    throw new RangeError("tempo bounds and limit must be positive and ordered");
  }
  return { minimumBpm, maximumBpm, limit };
}

const resolveTempoOptions = (options: TempoOptions): ValidatedTempoOptions => {
  return {
    minimumBpm: options.minimumBpm ?? 40,
    maximumBpm: options.maximumBpm ?? 240,
    limit: options.limit ?? 3,
  };
};

const smoothed = (values: readonly number[]): number[] => values.map((value, index) => (
  0.25 * (values[index - 1] ?? 0) + 0.5 * value + 0.25 * (values[index + 1] ?? 0)
));

/** Ranks periodicities in an onset-accent series; results remain hypotheses, not detected ground truth. */
export function rankTempoHypotheses(
  accents: readonly number[],
  sampleRateHz: number,
  hopSize: number,
  options: TempoOptions = {},
): TempoHypothesis[] {
  if (accents.length < 3) return [];
  const validatedOptions = validateTempoInputs(accents, sampleRateHz, hopSize, options);
  const smooth = smoothed(accents);
  const mean = meanOrZero(smooth);
  const framesPerMinute = 60 * sampleRateHz / hopSize;
  const ranked = rankTempoLags(smooth.map((value) => value - mean), framesPerMinute, validatedOptions);
  return normalizeScores(ranked).map(({ lag, confidence }) => Object.freeze({
    bpm: framesPerMinute / lag,
    confidence,
    lagFrames: lag,
    label: "tempo hypothesis" as const,
  }));
}

const minimumAccentScore = 0.15;

/** Ranks bar lengths by how far one beat in every k stands out, whichever beat the recording starts on. */
export function rankMeterHypotheses(
  accents: readonly number[],
  beatFrames: number,
  candidates: readonly number[] = [2, 3, 4, 6],
  limit = 3,
): MeterHypothesis[] {
  validateMeterInputs(accents, beatFrames, candidates, limit);
  const beats = beatStrengths(accents, beatFrames);
  const scored = candidates
    .map((beatsPerBar) => ({ beatsPerBar, score: accentScore(beats, beatsPerBar) }))
    .sort((left, right) => right.score - left.score || left.beatsPerBar - right.beatsPerBar);
  const best = scored.at(0)?.score ?? 0;
  if (best < minimumAccentScore) return [];
  // A bar of 4 also fits a bar of 2 twice over, so the shortest bar that explains the accents leads.
  const leader = scored
    .filter(({ score }) => score >= 0.85 * best)
    .reduce((shortest, candidate) => candidate.beatsPerBar < shortest.beatsPerBar ? candidate : shortest);
  return [leader, ...scored.filter((candidate) => candidate !== leader && candidate.score >= minimumAccentScore)]
    .slice(0, limit)
    .map(({ beatsPerBar, score }) => Object.freeze({
      beatsPerBar,
      confidence: score,
      label: "meter hypothesis" as const,
    }));
}

function validateMeterInputs(accents: readonly number[], beatFrames: number, candidates: readonly number[], limit: number): void {
  if (!accents.every(isFiniteNonNegative)) {
    throw new RangeError("onset accents must be finite and non-negative");
  }
  if (!isPositiveFinite(beatFrames)) throw new RangeError("beatFrames must be positive and finite");
  if (!isPositiveSafeInteger(limit) || candidates.length === 0) {
    throw new RangeError("limit and candidates must be non-empty positive integers");
  }
  if (!candidates.every((beatsPerBar) => Number.isSafeInteger(beatsPerBar) && beatsPerBar >= 2)) {
    throw new RangeError("meter candidates must contain integers of at least two beats");
  }
}

/** Accent at every beat, stepping by the fractional beat length from the phase with the strongest beats. */
function beatStrengths(accents: readonly number[], beatFrames: number): number[] {
  let best: number[] = [];
  for (let phase = 0; phase < beatFrames; phase += 1) {
    const beats: number[] = [];
    for (let position = phase; position <= accents.length - 1; position += beatFrames) {
      const index = Math.round(position);
      beats.push(accentAt(accents, index));
    }
    if (meanOrZero(beats) > meanOrZero(best)) best = beats;
  }
  return best;
}

/**
 * Best contrast over every possible downbeat position. Nearly all downbeats must stand out, hence the
 * lower quartile: with the median, every second downbeat of a bar of 2 could be a weak beat of a bar of 4.
 */
function accentScore(beats: readonly number[], beatsPerBar: number): number {
  if (beats.length < 2 * beatsPerBar) return 0;
  let best = 0;
  for (let phase = 0; phase < beatsPerBar; phase += 1) {
    const downbeat = quantile(beats.filter((_, index) => index % beatsPerBar === phase), 0.25);
    const other = quantile(beats.filter((_, index) => index % beatsPerBar !== phase), 0.5);
    if (downbeat > 0) best = Math.max(best, (downbeat - other) / downbeat);
  }
  return best;
}

function quantile(values: readonly number[], fraction: number): number {
  const sorted = [...values].sort((left, right) => left - right);
  const position = (sorted.length - 1) * fraction;
  const below = sorted[Math.floor(position)];
  return below + (sorted[Math.ceil(position)] - below) * (position % 1);
}

const meanOrZero = (values: readonly number[]): number => {
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
};

// One note, or two, cannot tell a major chord from a minor one.
const minimumChordShare = 0.1;
const minimumChordPitchClasses = 3;

/**
 * Returns ranked, deliberately coarse major/minor/no-chord hypotheses from a 12-bin chroma vector. `notes` is the same
 * without overtones: the third partial of C is a G, so two notes would otherwise pass for a triad.
 */
export function rankChordHypotheses(chroma: ArrayLike<number>, notes: ArrayLike<number> = chroma, limit = 3): ChordHypothesis[] {
  const chromaValues = validatedChroma(chroma);
  if (!isPositiveSafeInteger(limit)) throw new RangeError("limit must be a positive safe integer");
  const total = chromaValues.reduce((sum, value) => sum + value, 0);
  if (total === 0) return [noChordHypothesis()];
  const normalized = chromaValues.map((value) => value / total);
  const noteValues = validatedChroma(notes);
  const noteTotal = noteValues.reduce((sum, value) => sum + value, 0);
  if (noteValues.filter((value) => value >= minimumChordShare * noteTotal).length < minimumChordPitchClasses) return [noChordHypothesis()];
  return scoreChords(normalized)
    .sort((left, right) => right.score - left.score || left.label.localeCompare(right.label))
    .slice(0, limit)
    .map(({ rootPitchClass, quality, score, label }) => Object.freeze({ rootPitchClass, quality, confidence: score, label }));
}

function validatedChroma(chroma: ArrayLike<number>): number[] {
  const values = Array.from(chroma);
  if (values.length !== 12 || !values.every(isFiniteNonNegative)) {
    throw new RangeError("chroma must contain twelve finite non-negative values");
  }
  return values;
}

function noChordHypothesis(): ChordHypothesis {
  return Object.freeze({ rootPitchClass: null, quality: "no-chord", confidence: 1, label: "No chord" });
}
