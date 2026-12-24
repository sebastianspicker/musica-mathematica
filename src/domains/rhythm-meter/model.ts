import { assertPositiveInteger } from "../../shared/numeric/validation";

export type RhythmAnalysis = Readonly<{
  pulseCount: number;
  density: number;
  autocorrelation: readonly number[];
  spectrum: readonly Readonly<{ bin: number; real: number; imaginary: number; magnitude: number }>[];
}>;

export type MeterCandidate = Readonly<{
  beats: number;
  subdivisionsPerBeat: number;
  score: number;
}>;

function assertPattern(pattern: readonly number[]): void {
  if (pattern.length === 0) {
    throw new RangeError("pattern must not be empty");
  }
  if (!pattern.every((value) => value === 0 || value === 1)) {
    throw new RangeError("pattern must contain only 0 and 1 values");
  }
}

/** Evenly distributes `pulses` binary onsets over `steps`, starting with an onset. */
export function euclideanRhythm(pulses: number, steps: number): number[] {
  assertPositiveInteger("steps", steps);
  if (!Number.isSafeInteger(pulses) || pulses < 0 || pulses > steps) {
    throw new RangeError("pulses must be a safe integer between zero and steps");
  }
  return Array.from({ length: steps }, (_, index) => (index * pulses) % steps < pulses ? 1 : 0);
}

/** Cyclically rotates a sequence; positive values rotate onsets to later indices. */
export function rotateRhythm(pattern: readonly number[], steps: number): number[] {
  assertPattern(pattern);
  if (!Number.isSafeInteger(steps)) {
    throw new RangeError("steps must be a safe integer");
  }
  const offset = ((steps % pattern.length) + pattern.length) % pattern.length;
  return pattern.map((_, index) => pattern[(index - offset + pattern.length) % pattern.length]);
}

/** Circular binary-onset overlap for every non-negative lag. */
export function circularAutocorrelation(pattern: readonly number[]): number[] {
  assertPattern(pattern);
  return pattern.map((_, lag) =>
    pattern.reduce((sum, value, index) => sum + value * pattern[(index + lag) % pattern.length], 0),
  );
}

/** Direct DFT representation suitable for display or further deterministic analysis. */
export function rhythmSpectrum(pattern: readonly number[]): RhythmAnalysis["spectrum"] {
  assertPattern(pattern);
  const size = pattern.length;
  return Array.from({ length: size }, (_, bin) => {
    const { real, imaginary } = pattern.reduce(
      (sum, value, index) => {
        const angle = (-2 * Math.PI * bin * index) / size;
        return { real: sum.real + value * Math.cos(angle), imaginary: sum.imaginary + value * Math.sin(angle) };
      },
      { real: 0, imaginary: 0 },
    );
    return { bin, real, imaginary, magnitude: Math.hypot(real, imaginary) };
  });
}

export function analyzeRhythm(pattern: readonly number[]): RhythmAnalysis {
  assertPattern(pattern);
  const pulseCount = pattern.reduce((sum, value) => sum + value, 0);
  return {
    pulseCount,
    density: pulseCount / pattern.length,
    autocorrelation: circularAutocorrelation(pattern),
    spectrum: rhythmSpectrum(pattern),
  };
}

/** Cyclic distances from each onset to the next, starting at the first onset. A single onset is its own neighbour. */
export function onsetIntervals(pattern: readonly number[]): number[] {
  assertPattern(pattern);
  const onsets = onsetPositions(pattern);
  return onsets.map((step, index) => (index + 1 < onsets.length ? onsets[index + 1] : onsets[0] + pattern.length) - step);
}

export function onsetPositions(pattern: readonly number[]): number[] {
  return pattern.flatMap((value, index) => (value === 1 ? [index] : []));
}

/** The non-zero lag with the most overlapping onsets, or null when all lags are equal. Lags above half the cycle mirror the lower ones; the shortest lag wins a tie. */
export function strongestLag(autocorrelation: readonly number[]): Readonly<{ lag: number; overlap: number }> | null {
  const overlaps = autocorrelation.slice(1, Math.floor(autocorrelation.length / 2) + 1);
  const overlap = Math.max(...overlaps);
  if (overlaps.length === 0 || overlap === Math.min(...overlaps)) return null;
  return { lag: overlaps.indexOf(overlap) + 1, overlap };
}

/** The strongest component that repeats at least once per cycle, or null for a flat spectrum. Mirror bins tie, so the lowest bin wins. */
export function strongestBin(spectrum: RhythmAnalysis["spectrum"]): number | null {
  const magnitudes = spectrum.slice(1, Math.floor(spectrum.length / 2) + 1).map((entry) => entry.magnitude);
  const largest = Math.max(...magnitudes);
  if (magnitudes.length === 0 || largest - Math.min(...magnitudes) < 1e-9) return null;
  return magnitudes.findIndex((magnitude) => magnitude > largest - 1e-9) + 1;
}

/** Scores candidate equal subdivisions only from chance-corrected onset alignment; it does not infer a performed meter. */
export function rankMeterCandidates(
  pattern: readonly number[],
  allowedBeats: readonly number[] = [2, 3, 4, 5, 6, 7],
): MeterCandidate[] {
  assertPattern(pattern);
  if (allowedBeats.length === 0) {
    throw new RangeError("allowedBeats must not be empty");
  }
  const candidates = allowedBeats.flatMap((beats) => {
    assertPositiveInteger("beats", beats);
    if (pattern.length % beats !== 0) {
      return [];
    }
    const subdivisionsPerBeat = pattern.length / beats;
    // One step per beat aligns every onset trivially, so it is not a meter candidate.
    if (subdivisionsPerBeat < 2) {
      return [];
    }
    const alignedOnsets = pattern.reduce((sum, value, index) => sum + (index % subdivisionsPerBeat === 0 ? value : 0), 0);
    const aligned = alignedOnsets / Math.max(1, pattern.reduce((sum, value) => sum + value, 0));
    // Chance-correct: a random onset lands on a beat with probability 1/subdivisionsPerBeat.
    const chance = 1 / subdivisionsPerBeat;
    // Rounded so float noise cannot break ties.
    return [{ beats, subdivisionsPerBeat, score: Number(Math.max(0, (aligned - chance) / (1 - chance)).toFixed(12)) }];
  });
  return candidates.sort((left, right) => right.score - left.score || left.beats - right.beats);
}

/**
 * Made-up onset strengths, one per half beat over two bars of four beats: strongest on the bar lines,
 * then mid-bar, then the other beats, weakest between beats. One lies between any two neighbouring
 * threshold settings from 0.10 to 0.90, so every step of the threshold in that range changes the kept events.
 */
export const onsetStrengths: readonly number[] = [
  0.87, 0.32, 0.67, 0.17, 0.77, 0.42, 0.57, 0.22,
  0.82, 0.27, 0.62, 0.12, 0.72, 0.37, 0.52, 0.47,
];

/** The known tempo first, then its simple multiples, as far as they lie between 40 and 220 BPM. */
export function tempoCandidates(tempoBpm: number, family: string): number[] {
  const divisors = family === "duple" ? [2] : family === "triple" ? [3] : [2, 3];
  return [tempoBpm, ...divisors.flatMap((divisor) => [tempoBpm / divisor, tempoBpm * divisor])]
    .filter((candidate) => candidate >= 40 && candidate <= 220);
}
