/** Drawings and sounds of the measurement-and-inference lessons, computed from the same model as their results. */
import type { LessonPresentation } from "../../curriculum/presentation";
import { click, pulseTimes, score } from "../support/sound";
import { eventComparison, printed, sampleSummary, tempoRecovery } from "./evaluators";

export const uncertaintyPresentation: LessonPresentation = {
  figure: (factors) => {
    const { trueValue, noise, values, mean, lower, upper, containsTrue } = sampleSummary(factors);
    // The interval of a small sample can reach beyond the values themselves.
    const reach = Math.max(1, noise * 1.1, (trueValue - lower) * 1.1, (upper - trueValue) * 1.1);
    return {
      kind: "dots",
      description: `${values.length} values with a mean of ${printed(mean, 2)} units and a 95% interval from ${printed(lower, 2)} to ${printed(upper, 2)}. The interval ${containsTrue ? "contains" : "misses"} the generating value ${trueValue}.`,
      axis: { label: "Value", unit: "units", min: trueValue - reach, max: trueValue + reach },
      values,
      center: { at: mean, label: "Mean" },
      interval: { from: lower, to: upper, label: "95% interval" },
      reference: { at: trueValue, label: "Generating value" },
    };
  },
  sound: () => ({ events: null, reason: "These values are plain numbers without a pitch or a place in time, so there is nothing to hear." }),
};

export const recoveryPresentation: LessonPresentation = {
  figure: (factors) => {
    const { jitterMs, intervalsMs, beatMs, medianMs, lowerMs, upperMs } = tempoRecovery(factors);
    // Two neighbouring onsets can each move by the full variation; without any, the axis still shows 5% either side.
    const reach = Math.max(2.1 * jitterMs, 0.05 * beatMs);
    return {
      kind: "dots",
      description: `${intervalsMs.length} gaps between onsets with a median of ${medianMs.toFixed(1)} ms and a middle half from ${lowerMs.toFixed(1)} to ${upperMs.toFixed(1)} ms. The true beat lasts ${beatMs.toFixed(1)} ms.`,
      axis: { label: "Gap between onsets", unit: "ms", min: beatMs - reach, max: beatMs + reach },
      values: intervalsMs,
      center: { at: medianMs, label: "Median" },
      interval: { from: lowerMs, to: upperMs, label: "Middle half" },
      reference: { at: beatMs, label: "True beat" },
    };
  },
  sound: (factors, seconds) => {
    const { onsets, beatMs } = tempoRecovery(factors);
    // One beat after the last expected onset the series starts again.
    const seriesSeconds = (onsets.length * beatMs) / 1000;
    return score(
      `A click on every onset, with its variation. ${seriesSeconds < seconds ? `The ${onsets.length} onsets repeat.` : `Playback stops after ${seconds} seconds.`}`,
      pulseTimes(seriesSeconds, seconds).flatMap((start) => onsets.map((onset) => click(start + onset))),
      seconds,
    );
  },
};

/** Distance between two reference clicks in playback. */
const pairSeconds = 0.5;

export const comparisonPresentation: LessonPresentation = {
  figure: (factors) => {
    const { offset, spread, differences, median, lower, upper } = eventComparison(factors);
    const min = Math.min(0, offset - spread);
    const max = Math.max(0, offset + spread);
    const margin = Math.max(5, (max - min) * 0.05);
    return {
      kind: "dots",
      description: `${differences.length} differences from the reference, positive when later: median ${printed(median, 1, true)} ms, middle half ${printed(lower, 1, true)} to ${printed(upper, 1, true)} ms. Zero means together.`,
      axis: { label: "Difference", unit: "ms", min: min - margin, max: max + margin },
      values: differences,
      center: { at: median, label: "Median" },
      interval: { from: lower, to: upper, label: "Middle half" },
      reference: { at: 0, label: "Together" },
    };
  },
  sound: (factors, seconds) => {
    const { differences } = eventComparison(factors);
    // Start late enough for the earliest event, so no pair begins before playback.
    const lead = Math.max(0, -Math.min(...differences)) / 1000;
    const pairs = pulseTimes(pairSeconds, seconds, lead)
      .map((at, index) => [click(at, false, 1320), click(at + differences[index % differences.length] / 1000, false, 660)])
      .filter((pair) => pair.every((event) => event.at < seconds));
    return score(
      `Pairs of clicks every half second: high for the reference, low for the shifted event. ${pairs.length < differences.length ? `Only the first ${pairs.length} of ${differences.length} pairs are played.` : `${differences.length} pairs${pairs.length > differences.length ? ", repeated" : ""}.`}`,
      pairs.flat(),
      seconds,
    );
  },
};
