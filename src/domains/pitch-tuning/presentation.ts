/** Drawings and sounds of the pitch-and-tuning lessons, computed from the same model as their results. */
import { audibleRangeHz, type LessonPresentation, type SoundEvent } from "../../curriculum/presentation";
import { score, tone } from "../support/sound";
import { dyad, edoGrid, errorText, nearestNote, numberText, octaveRange, ratioInterval, temperedInterval } from "./evaluators";
import { harmonicAmplitudes } from "./model";

const isAudible = (frequencyHz: number): boolean => frequencyHz >= audibleRangeHz.min && frequencyHz <= audibleRangeHz.max;
const playedRange = `${audibleRangeHz.min} to ${audibleRangeHz.max.toLocaleString("en-US")} Hz`;

function rulerAxis(cents: number) {
  const { min, max } = octaveRange(cents);
  return { label: "Interval above the reference", unit: "cents", min, max, ticks: edoGrid(1, { min, max }) };
}

export const ratiosLogsCentsPresentation: LessonPresentation = {
  figure: (factors) => {
    const { name, cents } = ratioInterval(factors);
    return {
      kind: "ruler",
      description: `The ratio ${name} stands at ${numberText(cents, 2)} cents on a ruler with a mark every 100 cents. Nearest piano interval: ${nearestNote(cents)}.`,
      axis: rulerAxis(cents),
      grid: { label: "12-EDO", positions: edoGrid(12, octaveRange(cents)) },
      target: { at: cents, label: name },
    };
  },
  sound: (factors, seconds) => {
    const { name, referenceHz, targetHz } = ratioInterval(factors);
    const round = seconds / 2;
    const events = [0, round].flatMap((start) => [
      tone(start, round / 4, referenceHz, 0.4),
      tone(start + round / 4, round / 4, targetHz, 0.4),
      tone(start + round / 2, round / 2, referenceHz, 0.4),
      tone(start + round / 2, round / 2, targetHz, 0.4),
    ]);
    const target = `${targetHz.toFixed(2)} Hz`;
    return score(
      isAudible(targetHz)
        ? `The reference at ${referenceHz} Hz, the target ${name} at ${target}, then both together. Played twice.`
        : `Only the reference at ${referenceHz} Hz, because the target at ${target} lies outside the ${playedRange} that can be played.`,
      events,
      seconds,
    );
  },
};

/** A harmonic tone whose partials add up to `level`. */
function harmonicTone(at: number, duration: number, fundamentalHz: number, amplitudes: readonly number[], level: number): SoundEvent[] {
  const total = amplitudes.reduce((sum, amplitude) => sum + amplitude, 0);
  return amplitudes.map((amplitude, index) => tone(at, duration, fundamentalHz * (index + 1), (level * amplitude) / total));
}

/** Enough partials to hear most shared pairs without drowning the fundamentals. */
const maximumPlayedPartials = 6;

/** Beats faster than this blend into roughness; the change is gradual, between about 15 and 20 per second. */
const fastestHeardBeating = 20;

export const temperamentsAndCommasPresentation: LessonPresentation = {
  figure: (factors) => {
    const { name, cents, divisions, steps, temperedCents, error } = temperedInterval(factors);
    const stepText = `step ${numberText(steps, 0)}`;
    return {
      kind: "ruler",
      description: `${name} stands at ${numberText(cents, 2)} cents. The nearest mark of ${divisions}-EDO, ${stepText}, stands at ${numberText(temperedCents, 2)} cents, ${errorText(error, name)}.`,
      axis: rulerAxis(cents),
      grid: { label: `${divisions}-EDO`, positions: edoGrid(divisions, octaveRange(cents)) },
      target: { at: cents, label: name },
      nearest: { at: temperedCents, label: stepText },
      // Below 10-EDO the nearest step can lie more than 60 cents away.
      zoom: Math.abs(error) > 60 ? 120 : 60,
    };
  },
  sound: (factors, seconds) => {
    const { ratio, name, divisions, referenceHz, targetHz, temperedHz, beating } = temperedInterval(factors);
    const sharedPartial = Math.max(ratio.upper, ratio.lower);
    const amplitudes = harmonicAmplitudes(Math.min(maximumPlayedPartials, sharedPartial), 1);
    const half = seconds / 2;
    const events = [targetHz, temperedHz].flatMap((upperHz, index) => [
      ...harmonicTone(index * half, half, referenceHz, amplitudes, 0.45),
      ...harmonicTone(index * half, half, upperHz, amplitudes, 0.45),
    ]);
    const beats = beating === 0
      ? "Both are the same."
      : sharedPartial > maximumPlayedPartials
        ? `The shared partials that beat (${ratio.upper} and ${ratio.lower}) are higher than the ${maximumPlayedPartials} that are played.`
        : beating * half < 1
          ? `In the second one the beating is too slow to hear: one beat takes ${numberText(1 / beating, 1)} seconds.`
          : beating > fastestHeardBeating
            ? `The second one sounds rough: ${numberText(beating, 1)} beats per second are too fast to hear one by one.`
            : `Listen for ${beating.toFixed(2)} beats per second in the second one.`;
    const silent = events.some((event) => !isAudible(event.frequencyHz)) ? ` Partials outside ${playedRange} are left out.` : "";
    return score(`The pure ${name}, then its nearest step in ${divisions}-EDO. ${beats}${silent}`, events, seconds);
  },
};

export const timbreChangesConsonancePresentation: LessonPresentation = {
  figure: (factors) => {
    const { cents, lower, upper, coincidencePercent, roughness } = dyad(factors);
    const stems = (partials: typeof lower) => partials.map((partial) => ({ x: partial.frequencyHz, y: partial.amplitude }));
    return {
      kind: "stems",
      description: `The partials of two tones ${cents} cents apart, ${lower.length} in each, starting at ${lower[0].frequencyHz.toFixed(0)} and ${upper[0].frequencyHz.toFixed(0)} Hz. Coincidence is ${coincidencePercent.toFixed(1)}% of a unison and roughness ${roughness.toFixed(3)}.`,
      x: { label: "Frequency", unit: "Hz", min: 0, max: upper[upper.length - 1].frequencyHz },
      y: { label: "Relative amplitude", unit: null, min: 0, max: 1 },
      series: [{ label: "Lower tone", stems: stems(lower) }, { label: "Upper tone", stems: stems(upper) }],
    };
  },
  sound: (factors, seconds) => {
    const { lower, upper } = dyad(factors);
    const amplitudes = lower.map((partial) => partial.amplitude);
    const half = seconds / 2;
    return score(
      `Both tones together with ${lower.length === 1 ? "one partial" : `${lower.length} partials`} each, played twice.`,
      [0, half].flatMap((at) => [lower, upper].flatMap((partials) => harmonicTone(at, half, partials[0].frequencyHz, amplitudes, 0.45))),
      seconds,
    );
  },
};
