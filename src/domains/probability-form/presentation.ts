/** Drawings and sounds of the probability-and-form lessons, computed from the same model as their results. */
import type { LessonPresentation } from "../../curriculum/presentation";
import { pulseTimes, score, tone } from "../support/sound";
import { binaryEntropy, chanceSequence, markovSequence, shownEvents, type BinaryEvent } from "./evaluators";

/** Length of one event in playback. */
const cellSeconds = 0.25;

/** The strip of events, indexed so that a cell of 1 names A; the playhead runs through the events that are played. */
const strip = (cells: readonly BinaryEvent[]) => ({
  kind: "strip" as const,
  timing: { secondsPerUnit: cellSeconds, loop: Math.min(cells.length, shownEvents) },
  states: ["B", "A"] as const,
  cells,
});

const playbackNote = (cells: readonly BinaryEvent[]) => (cells.length > shownEvents ? ` Playback covers the first ${shownEvents}.` : "");

const sequenceSound = (cells: readonly BinaryEvent[], seconds: number) => {
  const played = cells.slice(0, shownEvents);
  return score(
    `A high tone for A and a low tone for B, four events a second. ${cells.length > shownEvents ? `Only the first ${shownEvents} events are played.` : played.length < shownEvents ? "The sequence repeats." : "All events are played once."}`,
    pulseTimes(cellSeconds, seconds).map((at, index) => tone(at, 0.18, played[index % played.length] === 1 ? 660 : 440)),
    seconds,
  );
};

export const seededChancePresentation: LessonPresentation = {
  figure: (factors) => {
    const { probability, sequence, aCount, observed } = chanceSequence(factors);
    return {
      ...strip(sequence),
      description: `${sequence.length} events, ${aCount} of them A. The observed share of A is ${observed.toFixed(3)}, the chosen probability ${probability.toFixed(2)}.${playbackNote(sequence)}`,
      companion: { type: "share", expected: probability, observed },
    };
  },
  sound: (factors, seconds) => sequenceSound(chanceSequence(factors).sequence, seconds),
};

export const markovPresentation: LessonPresentation = {
  figure: (factors) => {
    const { matrix, sequence, transitions, longestRun } = markovSequence(factors);
    return {
      ...strip(sequence),
      description: `${sequence.length} events starting with A, with ${transitions} ${transitions === 1 ? "change" : "changes"} and a longest run of ${longestRun}. The table gives the probability of the next event: ${matrix[0][0].toFixed(2)} for the same one, ${matrix[0][1].toFixed(2)} for the other.${playbackNote(sequence)}`,
      companion: { type: "matrix", rows: matrix },
    };
  },
  sound: (factors, seconds) => sequenceSound(markovSequence(factors).sequence, seconds),
};

export const entropyPresentation: LessonPresentation = {
  figure: (factors) => {
    const { probability, sequence, aCount } = chanceSequence(factors);
    const information = binaryEntropy(probability);
    return {
      ...strip(sequence),
      description: `${sequence.length} events, ${aCount} of them A. The curve shows entropy against the probability of A, highest with 1 bit at 0.5; at ${probability.toFixed(2)} it is ${information.toFixed(3)} bits.${playbackNote(sequence)}`,
      companion: {
        type: "curve",
        x: { label: "Probability of A", unit: null, min: 0, max: 1, ticks: [0, 0.5, 1] },
        y: { label: "Entropy", unit: "bits", min: 0, max: 1, ticks: [0, 0.5, 1] },
        points: Array.from({ length: 51 }, (_, index) => ({ x: index / 50, y: binaryEntropy(index / 50) })),
        at: { x: probability, y: information },
      },
    };
  },
  sound: (factors, seconds) => sequenceSound(chanceSequence(factors).sequence, seconds),
};
