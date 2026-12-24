/** Drawings and sounds of the timbre-and-acoustics lessons, computed from the same model as their results. */
import { audibleRangeHz, type LessonPresentation, type SoundEvent } from "../../curriculum/presentation";
import { score, tone } from "../support/sound";
import { brightnessCourse, changingTone, hertz, sampledTone, shownBins, stringModes } from "./evaluators";
import { timbreAt } from "./model";

const isAudible = (frequencyHz: number): boolean => frequencyHz >= audibleRangeHz.min && frequencyHz <= audibleRangeHz.max;
const playedRange = `${audibleRangeHz.min} to ${hertz(audibleRangeHz.max)}`;

export const resonancePresentation: LessonPresentation = {
  figure: (factors) => {
    const modes = stringModes(factors);
    const highest = modes[modes.length - 1].frequencyHz;
    return {
      kind: "stems",
      description: `${modes.length === 1 ? "One mode" : `${modes.length} evenly spaced modes`} from ${modes[0].frequencyHz.toFixed(2)} to ${highest.toFixed(2)} Hz. Mode n is drawn with the assumed amplitude 1/n.`,
      x: { label: "Mode frequency", unit: "Hz", min: 0, max: highest },
      y: { label: "Assumed relative amplitude", unit: null, min: 0, max: 1 },
      series: [{ label: "Ideal modes", stems: modes.map((mode) => ({ x: mode.frequencyHz, y: mode.amplitude, label: String(mode.modeNumber) })) }],
    };
  },
  sound: (factors, seconds) => {
    const modes = stringModes(factors);
    const played = modes.filter((mode) => isAudible(mode.frequencyHz));
    if (played.length === 0) {
      return { events: null, reason: `All modes shown lie outside the ${playedRange} that can be played. Shorten the string or raise the wave speed.` };
    }
    const total = played.reduce((sum, mode) => sum + mode.amplitude, 0);
    // The last mode enters before two thirds of the time have passed, so that all of them sound together.
    const step = Math.min(0.75, (seconds * 2) / 3 / played.length);
    const omitted = modes.length - played.length;
    return score(
      `The modes enter one after another from low to high and then sound together.${omitted > 0 ? ` ${omitted} of ${modes.length} lie outside ${playedRange} and are left out.` : ""}`,
      played.map((mode, index) => tone(index * step, seconds - index * step, mode.frequencyHz, (0.9 * mode.amplitude) / total)),
      seconds,
    );
  },
};

export const aliasingPresentation: LessonPresentation = {
  figure: (factors) => {
    const { inputHz, aliasHz, nyquistHz, binWidthHz, bins } = sampledTone(factors);
    return {
      kind: "stems",
      description: `Frequency bins ${binWidthHz.toFixed(2)} Hz apart around ${hertz(aliasHz)}, where the input of ${hertz(inputHz)} appears. The Nyquist frequency is ${hertz(nyquistHz)}.`,
      x: { label: "Frequency", unit: "Hz", min: 0, max: 30_000, ticks: [0, 10_000, 20_000, 30_000] },
      y: { label: "Level relative to the peak", unit: null, min: 0, max: 1 },
      series: [{ label: "Represented tone", stems: bins.map((bin) => ({ x: bin.frequencyHz, y: bin.level })) }],
      markers: [{ at: nyquistHz, label: "Nyquist" }, { at: inputHz, label: "Input" }],
      zoom: { center: aliasHz, reach: shownBins * binWidthHz, label: `Bins around ${hertz(aliasHz)}` },
    };
  },
  sound: (factors, seconds) => {
    const { inputHz, aliasHz } = sampledTone(factors);
    const part = seconds / 4;
    if (!isAudible(inputHz) && !isAudible(aliasHz)) {
      return { events: null, reason: `The input of ${hertz(inputHz)} and the represented tone of ${hertz(aliasHz)} both lie outside the ${playedRange} that can be played.` };
    }
    const silent = [
      ...(isAudible(inputHz) ? [] : [" The input lies outside the range that can be played, so its turn is silent."]),
      ...(isAudible(aliasHz) ? [] : [" The represented tone lies outside the range that can be played, so its turn is silent."]),
    ].join("");
    return score(
      `The input of ${hertz(inputHz)}, then the tone of ${hertz(aliasHz)} that the samples represent. Played twice.${silent}`,
      [inputHz, aliasHz, inputHz, aliasHz].map((frequencyHz, index) => tone(index * part, part * 0.9, frequencyHz, 0.4)),
      seconds,
    );
  },
};

/** Six whole cycles of 150 Hz, so that overlapping grains join without a break. */
const grainStep = 0.04;
/** Six partials for eight seconds of grains stay within the number of sounds one lesson may schedule. */
const playedPartials = 6;

export const timeVaryingTimbrePresentation: LessonPresentation = {
  figure: (factors) => {
    const { points, duration, rangeText, brightestAt } = brightnessCourse(factors);
    return {
      kind: "curve",
      description: `The spectral centroid during a tone of ${duration.toFixed(2)} seconds. It ranges from ${rangeText} Hz and is highest at ${brightestAt.toFixed(3)} seconds.`,
      timing: { secondsPerUnit: 1, loop: duration },
      x: { label: "Time", unit: "s", min: 0, max: duration },
      y: { label: "Spectral centroid", unit: "Hz", min: 0, max: 1000 },
      series: [{ label: "Spectral centroid", points: points.map((point) => ({ x: point.timeSeconds, y: point.spectralCentroidHz })) }],
    };
  },
  sound: (factors, seconds) => {
    const model = changingTone(factors);
    const duration = model.attackSeconds + model.decaySeconds;
    const grains = Math.round(seconds / grainStep) - 1;
    const events = Array.from({ length: grains }, (_, index): SoundEvent[] => {
      const at = index * grainStep;
      // A grain is loudest one step after its start; the tone begins again whenever it has died away.
      const { amplitude, partials } = timbreAt(model, (at + grainStep) % duration);
      return partials.slice(0, playedPartials).map((partial) => ({
        at,
        duration: 2 * grainStep,
        frequencyHz: partial.frequencyHz,
        gain: 0.9 * amplitude * partial.amplitude,
        shape: "grain",
      }));
    }).flat();
    return score(
      `The tone at ${model.fundamentalHz} Hz, repeated as soon as it has died away. The first ${playedPartials} of its ${model.partialCount} partials are played, and changes faster than ${grainStep} seconds are smoothed.`,
      events,
      seconds,
    );
  },
};
