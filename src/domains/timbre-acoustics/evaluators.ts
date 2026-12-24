import type { EvaluationOutput, FactorValue } from "../../curriculum/contracts";
import {
  axes,
  readNumber,
  observable,
  result,
  readString,
  SYNTHETIC_PROVENANCE,
} from "../support/evaluation";
import {
  aliasFrequencyHz,
  fourierResolution,
  hannBinLevel,
  idealStringModes,
  timbreTrajectory,
  type ChangingTone,
} from "./model";

type Factors = Readonly<Record<string, FactorValue>>;

/** Modes of the chosen string with the amplitudes assumed for drawing and sound. */
export function stringModes(factors: Factors) {
  return idealStringModes(readNumber(factors, "length"), readNumber(factors, "waveSpeed"), Math.round(readNumber(factors, "partialCount")))
    .map((mode) => ({ ...mode, amplitude: 1 / mode.modeNumber }));
}

export function evaluateResonance(factors: Factors): EvaluationOutput {
  const modes = stringModes(factors);
  const first = modes[0];
  return result({
    headline: "Modes of an ideal string",
    result: `The first mode vibrates at ${first.frequencyHz.toFixed(2)} Hz`,
    observables: [
      observable({ id: "fundamental", label: "First mode", value: first.frequencyHz, unit: "Hz", claimId: "math.identity", precision: 2 }),
      observable({ id: "wavelength", label: "Wavelength of the first mode", value: first.wavelengthMeters, unit: "m", claimId: "math.identity", precision: 2 }),
      observable({ id: "highestMode", label: "Highest mode shown", value: modes[modes.length - 1].frequencyHz, unit: "Hz", claimId: "math.identity", precision: 2 }),
    ],
    trace: modes.map((mode) => ({ x: mode.frequencyHz, y: mode.amplitude, series: "Ideal modes" })),
    visualKind: "spectrum",
    annotation: "The amplitudes 1/n are chosen for illustration; the string model fixes only the frequencies. Stiffness, damping and the body of the instrument are left out.",
    traceAxes: axes("Mode frequency", "Hz", "Assumed relative amplitude (1/n)", null),
  });
}

/** Bins drawn on each side of the peak. */
export const shownBins = 8;

/** Frequencies are written with a separator from 10,000 Hz, as on the controls. */
export const hertz = (value: number): string => `${value >= 10_000 ? value.toLocaleString("en-US") : value} Hz`;

/** Where a sampled tone appears, and the level of the bins around it. */
export function sampledTone(factors: Factors) {
  const inputHz = readNumber(factors, "frequencyHz");
  const resolution = fourierResolution(Number(readString(factors, "sampleRateHz")), Number(readString(factors, "frameSize")));
  const aliasHz = aliasFrequencyHz(inputHz, resolution.sampleRateHz);
  const position = aliasHz / resolution.binWidthHz;
  const first = Math.max(0, Math.ceil(position - shownBins));
  const last = Math.min(resolution.frameSize / 2, Math.floor(position + shownBins));
  const bins = Array.from({ length: last - first + 1 }, (_, index) => ({
    frequencyHz: (first + index) * resolution.binWidthHz,
    level: hannBinLevel(first + index - position),
  }));
  return { ...resolution, inputHz, aliasHz, aliased: inputHz > resolution.nyquistHz, bins };
}

export function evaluateAliasing(factors: Factors): EvaluationOutput {
  const { inputHz, aliasHz, aliased, binWidthHz, nyquistHz, frameDurationSeconds, bins } = sampledTone(factors);
  return result({
    headline: "What the spectrum shows",
    result: `A tone of ${hertz(inputHz)} appears at ${hertz(aliasHz)}`,
    observables: [
      observable({ id: "alias", label: "Represented frequency", value: aliasHz, unit: "Hz", claimId: "math.identity", precision: 0 }),
      observable({ id: "binSpacing", label: "Distance between bins", value: binWidthHz, unit: "Hz", claimId: "math.identity", precision: 2 }),
      observable({ id: "nyquist", label: "Nyquist frequency", value: nyquistHz, unit: "Hz", claimId: "math.identity", precision: 0 }),
      observable({
        id: "aliased",
        label: "Is the tone too high for the sample rate?",
        value: aliased ? `yes, ${hertz(inputHz)} appears at ${hertz(aliasHz)}` : "no, it keeps its frequency",
        unit: null,
        claimId: "math.identity",
      }),
      observable({ id: "frameDuration", label: "Length of one frame", value: frameDurationSeconds * 1000, unit: "ms", claimId: "math.identity", precision: 1 }),
    ],
    trace: bins.map((bin) => ({ x: bin.frequencyHz, y: bin.level, series: "Bins around the represented tone" })),
    visualKind: "spectrum",
    annotation: "Every frame is shaped by a Hann window, which spreads the peak over neighbouring bins; the 8 nearest on each side are drawn. Close to 0 Hz and to the Nyquist frequency their height also depends on the phase, which is left out. Real converters filter out tones above the Nyquist frequency first, and this model does not.",
    traceAxes: axes("Frequency", "Hz", "Level relative to the peak", null),
  });
}

/** The changing tone of the lesson; pitch and number of partials are fixed. */
export function changingTone(factors: Factors): ChangingTone {
  return {
    fundamentalHz: 150,
    partialCount: 12,
    attackSeconds: readNumber(factors, "attackMs") / 1000,
    decaySeconds: readNumber(factors, "decayMs") / 1000,
    brightnessModulationHz: readNumber(factors, "modulationHz"),
    brightnessModulationDepth: readNumber(factors, "modulationDepth"),
  };
}

/** The centroid over the whole tone with its darkest and brightest moments. */
export function brightnessCourse(factors: Factors) {
  const tone = changingTone(factors);
  const points = timbreTrajectory(tone);
  const centroids = points.map((point) => point.spectralCentroidHz);
  const highest = Math.max(...centroids);
  return {
    points,
    duration: tone.attackSeconds + tone.decaySeconds,
    rangeText: `${Math.min(...centroids).toFixed(0)} to ${highest.toFixed(0)}`,
    brightestAt: points[centroids.indexOf(highest)].timeSeconds,
    cycles: (tone.attackSeconds + tone.decaySeconds) * tone.brightnessModulationHz,
  };
}

export function evaluateTimeVaryingTimbre(factors: Factors): EvaluationOutput {
  const { points, duration, rangeText, brightestAt, cycles } = brightnessCourse(factors);
  return result({
    headline: "Brightness over time",
    result: `The centroid runs from ${rangeText} Hz and is highest at ${brightestAt.toFixed(3)} s`,
    observables: [
      observable({ id: "centroidRange", label: "Range of the spectral centroid", value: rangeText, unit: "Hz", claimId: "heuristic.transparent" }),
      observable({ id: "brightestAt", label: "Brightest moment", value: brightestAt, unit: "s", claimId: "heuristic.transparent", precision: 3 }),
      observable({ id: "brightnessCycles", label: "Brightness waves during the tone", value: cycles, unit: null, claimId: "model.deterministic", precision: 2 }),
      observable({ id: "duration", label: "Length of the tone", value: duration, unit: "s", claimId: "model.deterministic", precision: 2 }),
    ],
    trace: points.map((point) => ({ x: point.timeSeconds, y: point.spectralCentroidHz, series: "Spectral centroid" })),
    visualKind: "spectrum",
    annotation: "The tone is fixed at 150 Hz with 12 partials. The link between level and brightness is a simple rule of this model, and the centroid is only a rough measure of what a listener calls bright.",
    traceAxes: axes("Time", "s", "Spectral centroid", "Hz"),
    provenance: SYNTHETIC_PROVENANCE,
  });
}
