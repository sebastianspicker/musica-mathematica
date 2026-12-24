import {
  assertNonNegativeFinite,
  assertPositiveFinite,
  assertPositiveInteger,
} from "../../shared/numeric/validation";

export type IdealMode = Readonly<{
  modeNumber: number;
  frequencyHz: number;
  wavelengthMeters: number;
}>;

export type AdditivePartial = Readonly<{
  partialNumber: number;
  frequencyHz: number;
  amplitude: number;
}>;

export type FourierResolution = Readonly<{
  sampleRateHz: number;
  frameSize: number;
  nyquistHz: number;
  binWidthHz: number;
  frameDurationSeconds: number;
}>;

export type TimbreTrajectoryPoint = Readonly<{
  timeSeconds: number;
  amplitude: number;
  rolloffExponent: number;
  spectralCentroidHz: number;
}>;

/** Ideal fixed-string modes. Real instruments add stiffness, damping, radiation, and geometry. */
export function idealStringModes(
  lengthMeters: number,
  waveSpeedMetersPerSecond: number,
  modeCount: number,
): IdealMode[] {
  assertPositiveFinite("lengthMeters", lengthMeters);
  assertPositiveFinite("waveSpeedMetersPerSecond", waveSpeedMetersPerSecond);
  assertPositiveInteger("modeCount", modeCount);
  return Array.from({ length: modeCount }, (_, index) => {
    const modeNumber = index + 1;
    return Object.freeze({
      modeNumber,
      frequencyHz: (modeNumber * waveSpeedMetersPerSecond) / (2 * lengthMeters),
      wavelengthMeters: (2 * lengthMeters) / modeNumber,
    });
  });
}

/** A normalized harmonic spectrum with amplitudes proportional to 1 / n^rolloffExponent. */
export function additivePartials(
  fundamentalHz: number,
  partialCount: number,
  rolloffExponent = 1,
): AdditivePartial[] {
  assertPositiveFinite("fundamentalHz", fundamentalHz);
  assertPositiveInteger("partialCount", partialCount);
  assertNonNegativeFinite("rolloffExponent", rolloffExponent);
  const raw = Array.from({ length: partialCount }, (_, index) => {
    const partialNumber = index + 1;
    return {
      partialNumber,
      frequencyHz: fundamentalHz * partialNumber,
      amplitude: 1 / partialNumber ** rolloffExponent,
    };
  });
  const total = raw.reduce((sum, partial) => sum + partial.amplitude, 0);
  return raw.map((partial) => Object.freeze({ ...partial, amplitude: partial.amplitude / total }));
}

/** Folds a sinusoid into the non-negative principal alias below Nyquist. */
export function aliasFrequencyHz(frequencyHz: number, sampleRateHz: number): number {
  assertNonNegativeFinite("frequencyHz", frequencyHz);
  assertPositiveFinite("sampleRateHz", sampleRateHz);
  const halfRate = sampleRateHz / 2;
  const signed = ((frequencyHz + halfRate) % sampleRateHz + sampleRateHz) % sampleRateHz - halfRate;
  return Math.abs(signed);
}

export function fourierResolution(
  sampleRateHz: number,
  frameSize: number,
): FourierResolution {
  assertPositiveFinite("sampleRateHz", sampleRateHz);
  assertPositiveInteger("frameSize", frameSize);
  return Object.freeze({
    sampleRateHz,
    frameSize,
    nyquistHz: sampleRateHz / 2,
    binWidthHz: sampleRateHz / frameSize,
    frameDurationSeconds: frameSize / sampleRateHz,
  });
}

/** Level of a Hann-windowed sinusoid in a bin `offset` bins away from its frequency, relative to its peak. */
export function hannBinLevel(offset: number): number {
  const distance = Math.abs(offset);
  // At whole offsets the formula is 0/0 or a rounding error away from zero.
  const whole = Math.round(distance);
  if (Math.abs(distance - whole) < 1e-9) return whole === 0 ? 1 : whole === 1 ? 0.5 : 0;
  return Math.abs(Math.sin(Math.PI * distance) / (Math.PI * distance * (1 - distance * distance)));
}

/** Piecewise-linear attack and decay envelope used only for the synthetic lesson model. */
export function attackDecayEnvelope(
  timeSeconds: number,
  attackSeconds: number,
  decaySeconds: number,
): number {
  assertNonNegativeFinite("timeSeconds", timeSeconds);
  assertPositiveFinite("attackSeconds", attackSeconds);
  assertPositiveFinite("decaySeconds", decaySeconds);
  if (timeSeconds <= attackSeconds) return timeSeconds / attackSeconds;
  if (timeSeconds >= attackSeconds + decaySeconds) return 0;
  return 1 - (timeSeconds - attackSeconds) / decaySeconds;
}

export type ChangingTone = Readonly<{
  fundamentalHz: number;
  partialCount: number;
  attackSeconds: number;
  decaySeconds: number;
  brightnessModulationHz: number;
  brightnessModulationDepth: number;
}>;

/**
 * Level and spectrum of the changing tone at one moment. The roll-off exponent falls as the modulation
 * rises and grows as the tone gets quieter, so quiet moments are darker.
 */
export function timbreAt(tone: ChangingTone, timeSeconds: number): TimbreTrajectoryPoint & Readonly<{ partials: readonly AdditivePartial[] }> {
  const depth = tone.brightnessModulationDepth;
  assertNonNegativeFinite("brightnessModulationHz", tone.brightnessModulationHz);
  if (!Number.isFinite(depth) || depth < 0 || depth > 1) {
    throw new RangeError("brightnessModulationDepth must be between zero and one");
  }
  const amplitude = attackDecayEnvelope(timeSeconds, tone.attackSeconds, tone.decaySeconds);
  const modulation = Math.sin(2 * Math.PI * tone.brightnessModulationHz * timeSeconds);
  const rolloffExponent = Math.max(0.05, 1.25 * (1 - depth * modulation) + (1 - amplitude));
  const partials = additivePartials(tone.fundamentalHz, tone.partialCount, rolloffExponent);
  return {
    timeSeconds,
    amplitude,
    rolloffExponent,
    spectralCentroidHz: partials.reduce((sum, partial) => sum + partial.frequencyHz * partial.amplitude, 0),
    partials,
  };
}

/** The whole tone in steps of 5 ms, so that the end of an attack set in such steps is always included. */
export function timbreTrajectory(tone: ChangingTone): TimbreTrajectoryPoint[] {
  const steps = Math.ceil((tone.attackSeconds + tone.decaySeconds) * 200 - 1e-6);
  return Array.from({ length: steps + 1 }, (_, index) => {
    const { timeSeconds, amplitude, rolloffExponent, spectralCentroidHz } = timbreAt(tone, index / 200);
    return { timeSeconds, amplitude, rolloffExponent, spectralCentroidHz };
  });
}
