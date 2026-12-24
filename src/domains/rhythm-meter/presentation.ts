/** Drawings and sounds of the rhythm-and-metre lessons, computed from the same model as their results. */
import type { LessonPresentation } from "../../curriculum/presentation";
import { click, pulseTimes, score } from "../support/sound";
import { cyclePattern, onsetEvents, selfOverlap } from "./evaluators";
import { onsetPositions } from "./model";

/** Length of one step of a pattern in playback. */
const stepSeconds = 0.2;

/** Repeats the pattern: a click on each onset, higher on the first step, and a faint tick on every rest. */
const patternSound = (pattern: readonly number[], seconds: number) => score(
  "The pattern repeats with a click on every onset, higher on step 1, and a faint tick on the other steps. Each step lasts 0.2 seconds.",
  pulseTimes(stepSeconds, seconds).map((at, index) => {
    const step = index % pattern.length;
    return pattern[step] === 1 ? click(at, step === 0) : { ...click(at), gain: 0.12 };
  }),
  seconds,
);

export const cyclesPresentation: LessonPresentation = {
  figure: (factors) => {
    const pattern = cyclePattern(factors);
    const onsets = onsetPositions(pattern);
    const listed = onsets.map((step) => step + 1).join(", ");
    return {
      kind: "circle",
      description: `A circle of ${pattern.length} steps, clockwise from step 1 at the top. ${onsets.length === 0 ? "No step has an onset." : `Onsets on ${onsets.length === 1 ? "step" : "steps"} ${listed}.`}`,
      timing: { secondsPerUnit: pattern.length * stepSeconds, loop: 1 },
      steps: pattern.length,
      groups: [{ label: "Onsets", role: "result", shape: "polygon", positions: onsets.map((step) => step / pattern.length) }],
    };
  },
  sound: (factors, seconds) => patternSound(cyclePattern(factors), seconds),
};

export const autocorrelationPresentation: LessonPresentation = {
  figure: (factors) => {
    const { pattern, pulseCount, autocorrelation, strongest } = selfOverlap(factors);
    const half = Math.floor(pattern.length / 2);
    const stems = autocorrelation.slice(1, half + 1).map((overlap, index) => ({ x: index + 1, y: overlap }));
    return {
      kind: "stems",
      description: `Onsets that line up when the pattern is shifted by 1 to ${half} steps: ${stems.map((stem) => stem.y).join(", ")}. ${strongest ? `The strongest lag is ${strongest.lag}.` : "No lag stands out."} Longer shifts repeat these values in reverse.`,
      x: { label: "Lag", unit: "steps", min: 0, max: half },
      y: { label: "Onsets that line up", unit: null, min: 0, max: Math.max(1, pulseCount) },
      series: [{ label: "Overlap", stems }],
      ...(strongest ? { markers: [{ at: strongest.lag, label: `Strongest lag: ${strongest.lag}` }] } : {}),
    };
  },
  sound: (factors, seconds) => patternSound(cyclePattern(factors), seconds),
};

export const recordedOnsetPresentation: LessonPresentation = {
  figure: (factors) => {
    const { events, threshold, durationSeconds } = onsetEvents(factors);
    const kept = events.filter((event) => event.kept).length;
    return {
      kind: "lanes",
      description: `${events.length} onsets over ${durationSeconds.toFixed(2)} seconds, drawn as high as they are strong. ${kept} reach the threshold of ${threshold.toFixed(2)}; the others are muted.`,
      timing: { secondsPerUnit: 1, loop: durationSeconds },
      time: { label: "Time", unit: "s", min: 0, max: durationSeconds },
      lanes: [{
        label: "Onset strength",
        events: events.map((event) => ({ at: event.at, weight: event.strength, ...(event.kept ? {} : { muted: true }) })),
        threshold,
      }],
    };
  },
  sound: (factors, seconds) => {
    const { events, halfBeat } = onsetEvents(factors);
    if (!events.some((event) => event.kept)) return { events: null, reason: "No event reaches the threshold, so there is nothing to play. Lower the threshold to hear events." };
    return score(
      "A click for every event that reaches the threshold, louder for stronger events. Weaker events are silent, and the two bars repeat.",
      pulseTimes(halfBeat, seconds).flatMap((at, index) => {
        const event = events[index % events.length];
        return event.kept ? [{ ...click(at), gain: event.strength }] : [];
      }),
      seconds,
    );
  },
};
