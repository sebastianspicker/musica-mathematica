import type { EvaluationOutput, FactorValue } from "../../curriculum/contracts";
import {
  axes,
  readNumber,
  observable,
  result,
  SYNTHETIC_PROVENANCE,
} from "../support/evaluation";
import {
  createSeededRandom,
  entropy,
  generateMarkovSequence,
  stationaryDistribution,
  surprisal,
} from "./model";

type Factors = Readonly<Record<string, FactorValue>>;
/** One event of a sequence: 1 is A, 0 is B. */
export type BinaryEvent = 0 | 1;

/** Playback and the printed sequence stop after this many events. */
export const shownEvents = 32;

const countA = (sequence: readonly BinaryEvent[]): number => sequence.filter((event) => event === 1).length;

const sequenceTrace = (sequence: readonly BinaryEvent[]) => sequence.map((event, index) => ({ x: index + 1, y: event, series: "Events" }));

/** Independent draws, each A with the chosen probability. */
export function chanceSequence(factors: Factors) {
  const probability = readNumber(factors, "probability");
  const length = Math.round(readNumber(factors, "length"));
  const random = createSeededRandom(Math.round(readNumber(factors, "seed")));
  const sequence = Array.from({ length }, (): BinaryEvent => (random() < probability ? 1 : 0));
  const aCount = countA(sequence);
  return { probability, sequence, aCount, observed: aCount / length };
}

export function evaluateSeededChance(factors: Factors): EvaluationOutput {
  const { probability, sequence, aCount, observed } = chanceSequence(factors);
  const letters = sequence.slice(0, shownEvents).map((event) => (event === 1 ? "A" : "B")).join("");
  return result({
    headline: "Share of A in one sequence",
    result: `${aCount} of ${sequence.length} events are A`,
    observables: [
      observable({ id: "observed", label: "Observed share of A", value: observed, unit: null, precision: 3 }),
      observable({ id: "aCount", label: "Number of A", value: aCount, unit: null, precision: 0 }),
      // Rounded to its printed digits, so a tiny negative difference does not print as −0.000.
      observable({ id: "difference", label: "Observed share minus probability", value: Number((observed - probability).toFixed(3)) || 0, unit: null, precision: 3 }),
      observable({ id: "sequence", label: "Sequence", value: sequence.length > shownEvents ? `${letters}…` : letters, unit: null }),
    ],
    trace: sequenceTrace(sequence),
    visualKind: "distribution",
    annotation: `Each event is drawn on its own, without memory. The printed sequence and the playback stop after ${shownEvents} events; the share counts all of them.`,
    traceAxes: axes("Event", null, "1 = A, 0 = B", null),
    provenance: SYNTHETIC_PROVENANCE,
  });
}

/** A chain that starts in A and repeats its last event with the chosen probability. */
export function markovSequence(factors: Factors) {
  const stay = readNumber(factors, "stayProbability");
  const length = Math.round(readNumber(factors, "length"));
  // Rows are the current event, columns the next one, both in the order A, B.
  const matrix = [[stay, 1 - stay], [1 - stay, stay]];
  const sequence = generateMarkovSequence(matrix, 0, length, createSeededRandom(Math.round(readNumber(factors, "seed"))))
    .map((state): BinaryEvent => (state === 0 ? 1 : 0));
  const runs = runLengths(sequence);
  return {
    matrix,
    sequence,
    transitions: runs.length - 1,
    longestRun: Math.max(...runs),
    meanRun: length / runs.length,
    observedA: countA(sequence) / length,
    longRunShare: stationaryDistribution(matrix)[0],
  };
}

function runLengths(sequence: readonly BinaryEvent[]): number[] {
  const starts = sequence.flatMap((event, index) => (index === 0 || event !== sequence[index - 1] ? [index] : []));
  return starts.map((start, index) => (starts.at(index + 1) ?? sequence.length) - start);
}

export function evaluateMarkov(factors: Factors): EvaluationOutput {
  const { sequence, transitions, longestRun, meanRun, observedA, longRunShare } = markovSequence(factors);
  return result({
    headline: "Runs in one sequence",
    result: `${transitions} ${transitions === 1 ? "change" : "changes"} in ${sequence.length} events`,
    observables: [
      observable({ id: "transitions", label: "Changes between A and B", value: transitions, unit: null, precision: 0 }),
      observable({ id: "longestRun", label: "Longest run", value: longestRun, unit: "events", precision: 0 }),
      observable({ id: "meanRun", label: "Average run", value: meanRun, unit: "events", precision: 2 }),
      observable({ id: "observedA", label: "Observed share of A", value: observedA, unit: null, precision: 3 }),
      observable({ id: "longRunShare", label: "Share of A in the long run", value: longRunShare, unit: null, claimId: "math.identity", precision: 3 }),
    ],
    trace: sequenceTrace(sequence),
    visualKind: "distribution",
    annotation: "The sequence always starts in A. A and B are treated alike, so their long-run shares are equal for every setting.",
    traceAxes: axes("Event", null, "1 = A, 0 = B", null),
    provenance: SYNTHETIC_PROVENANCE,
  });
}

/** Entropy of two events with probabilities p and 1 − p, in bits. */
export const binaryEntropy = (probability: number): number => entropy([probability, 1 - probability]);

export function evaluateInformation(factors: Factors): EvaluationOutput {
  const { probability, sequence, observed } = chanceSequence(factors);
  const information = binaryEntropy(probability);
  return result({
    headline: "Entropy of the chosen probabilities",
    result: `${information.toFixed(3)} bits per event`,
    observables: [
      observable({ id: "entropy", label: "Entropy", value: information, unit: "bits per event", claimId: "math.identity", precision: 3 }),
      observable({ id: "observedA", label: "Observed share of A", value: observed, unit: null, precision: 3 }),
      observable({ id: "empiricalEntropy", label: "Entropy of the observed shares", value: binaryEntropy(observed), unit: "bits per event", precision: 3 }),
      observable({ id: "rareSurprisal", label: "Surprisal of the less likely event", value: surprisal(Math.min(probability, 1 - probability)), unit: "bits", claimId: "math.identity", precision: 3 }),
    ],
    trace: sequenceTrace(sequence),
    visualKind: "distribution",
    annotation: "Only the shares of A and B count here, not their order, so a strict pattern and a random sequence can have the same entropy.",
    traceAxes: axes("Event", null, "1 = A, 0 = B", null),
    provenance: SYNTHETIC_PROVENANCE,
  });
}
