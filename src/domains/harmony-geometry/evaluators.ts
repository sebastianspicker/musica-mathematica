import type { EvaluationOutput, FactorValue } from "../../curriculum/contracts";
import { pitchClassNames, scoreChords, triadPitchClasses, type TriadQuality } from "../../shared/harmony/chroma";
import {
  axes,
  readBoolean,
  readNumber,
  observable,
  result,
  readString,
  SYNTHETIC_PROVENANCE,
} from "../support/evaluation";
import {
  intervalClassVector,
  invertPitchClasses,
  minimalVoiceLeading,
  normalizePitchClass,
  shortestPath,
  transposePitchClasses,
} from "./model";

type Factors = Readonly<Record<string, FactorValue>>;

/** Name of a pitch, whatever its octave. */
export const noteName = (pitch: number): string => pitchClassNames[normalizePitchClass(pitch)];
export const noteNames = (pitches: readonly number[]): string => pitches.map(noteName).join(" ");

const pitchClassSets = new Map<string, readonly number[]>([
  ["major", [0, 4, 7]],
  ["minor", [0, 3, 7]],
  ["quartal", [0, 5, 10]],
  ["whole-tone", [0, 2, 4, 6]],
]);

/** The chosen set and its image. `images` pairs with `source` and keeps the direction of each move for the ear. */
export function pitchClassTransformation(factors: Factors) {
  const set = readString(factors, "set");
  const source = pitchClassSets.get(set);
  if (!source) throw new RangeError(`Unknown pitch-class set ${set}.`);
  const index = Math.round(readNumber(factors, "axis"));
  const inverted = readBoolean(factors, "invert");
  const mapped = inverted ? invertPitchClasses(source, index) : transposePitchClasses(source, index);
  return {
    source,
    index,
    inverted,
    mapped,
    images: source.map((pitch) => (inverted ? index - pitch : index + pitch)),
    transformed: [...mapped].sort((left, right) => left - right),
  };
}

const vectorText = (pitchClasses: readonly number[]): string => `⟨${intervalClassVector(pitchClasses).join(" ")}⟩`;

export function evaluatePitchClass(factors: Factors): EvaluationOutput {
  const { source, index, inverted, mapped, transformed } = pitchClassTransformation(factors);
  const same = transformed.join() === source.join();
  return result({
    headline: inverted ? `Inversion with index ${index}` : `Transposition up ${index} ${index === 1 ? "semitone" : "semitones"}`,
    result: `${noteNames(source)} becomes ${noteNames(transformed)}`,
    observables: [
      observable({ id: "transformed", label: "New notes", value: `${noteNames(transformed)} (${transformed.join(", ")})`, unit: null, claimId: "math.identity" }),
      observable({ id: "mapping", label: "Where each note goes", value: source.map((pitch, position) => `${noteName(pitch)} → ${noteName(mapped[position])}`).join(" · "), unit: null, claimId: "math.identity" }),
      observable({ id: "sourceVector", label: "Interval-class vector before", value: vectorText(source), unit: null, claimId: "math.identity" }),
      observable({ id: "transformedVector", label: "Interval-class vector after", value: vectorText(transformed), unit: null, claimId: "math.identity" }),
      observable({ id: "sameSet", label: "Same notes as before", value: same ? "yes" : "no", unit: null, claimId: "math.identity" }),
    ],
    trace: [
      ...source.map((pitchClass) => ({ x: pitchClass, y: 0, series: "Source set" })),
      ...transformed.map((pitchClass) => ({ x: pitchClass, y: 1, series: inverted ? "Inverted set" : "Transposed set" })),
    ],
    visualKind: "phase",
    annotation: "A vector counts the note pairs that lie 1, 2, 3, 4, 5 and 6 semitones apart. Pitch classes leave out octave, voicing, spelling and harmonic function.",
    traceAxes: axes("Pitch class", null, "Set (0 = source, 1 = result)", null),
  });
}

const chordPitchClasses = new Map<string, readonly number[]>([
  ["C", [0, 4, 7]], ["G", [7, 11, 2]], ["F", [5, 9, 0]], ["Am", [9, 0, 4]], ["Em", [4, 7, 11]], ["Dm", [2, 5, 9]],
]);
const chordNames = [...chordPitchClasses.keys()];

type ChordEdge = Readonly<{ from: string; to: string; operation: string }>;

/** All pairs among the six triads that differ in one note; none of them is a P pair. */
const oneNoteChanges: readonly ChordEdge[] = [
  { from: "Dm", to: "F", operation: "R" },
  { from: "F", to: "Am", operation: "L" },
  { from: "Am", to: "C", operation: "R" },
  { from: "C", to: "Em", operation: "L" },
  { from: "Em", to: "G", operation: "R" },
];
const fifthChain = ["F", "C", "G", "Dm", "Am", "Em"];
const fifthSteps: readonly ChordEdge[] = fifthChain.slice(1).map((to, index) => ({ from: fifthChain[index], to, operation: "fifth" }));

function chordNotes(name: string): readonly number[] {
  const notes = chordPitchClasses.get(name);
  if (!notes) throw new RangeError(`Unknown chord ${name}.`);
  return notes;
}

/** Both kinds of closeness between the chosen chords: smallest voice movement and steps in the chosen graph. */
export function chordProximity(factors: Factors) {
  const chordA = readString(factors, "chordA");
  const chordB = readString(factors, "chordB");
  const oneNote = readString(factors, "metric") === "tonnetz";
  const edges = oneNote ? oneNoteChanges : fifthSteps;
  const voiceLeading = minimalVoiceLeading(chordNotes(chordA), chordNotes(chordB));
  const links = edges.flatMap((edge) => {
    const from = chordNames.indexOf(edge.from);
    const to = chordNames.indexOf(edge.to);
    return [{ from, to, weight: 1 }, { from: to, to: from, weight: 1 }];
  });
  const nodes = shortestPath(chordNames.length, links, chordNames.indexOf(chordA), chordNames.indexOf(chordB));
  if (!nodes) throw new RangeError("The chord graph does not connect the chosen chords.");
  return { chordA, chordB, oneNote, edges, voiceLeading, path: nodes.map((node) => chordNames[node]) };
}

/** Describes a path with its operations, for example "C –L→ Em –R→ G". */
export function pathText(path: readonly string[], edges: readonly ChordEdge[]): string {
  if (path.length === 1) return `${path[0]}, no step needed`;
  return path.reduce((text, chord, index) => {
    const previous = path[index - 1];
    const edge = edges.find(({ from, to }) => (from === previous && to === chord) || (from === chord && to === previous));
    if (!edge) throw new RangeError(`No step leads from ${previous} to ${chord}.`);
    return `${text} –${edge.operation}→ ${chord}`;
  });
}

export const semitoneText = (count: number): string => `${count} ${count === 1 ? "semitone" : "semitones"}`;

/** Describes one voice, for example "G → A, up 2 semitones". */
export function moveText(move: Readonly<{ from: number; to: number; semitones: number }>): string {
  if (move.semitones === 0) return `${noteName(move.from)} stays`;
  return `${noteName(move.from)} → ${noteName(move.to)}, ${move.semitones > 0 ? "up" : "down"} ${semitoneText(Math.abs(move.semitones))}`;
}

export function evaluateVoiceLeading(factors: Factors): EvaluationOutput {
  const { chordA, chordB, oneNote, edges, voiceLeading, path } = chordProximity(factors);
  return result({
    headline: `From ${chordA} to ${chordB}`,
    result: `${semitoneText(voiceLeading.distance)} of movement in total`,
    observables: [
      observable({ id: "distance", label: "Smallest total voice movement", value: voiceLeading.distance, unit: voiceLeading.distance === 1 ? "semitone" : "semitones", claimId: "model.deterministic", precision: 0 }),
      observable({ id: "graphCost", label: oneNote ? "One-note changes between the chords" : "Steps of a fifth between roots", value: path.length - 1, unit: null, claimId: "model.deterministic", precision: 0 }),
      observable({ id: "moves", label: "Voice by voice", value: voiceLeading.moves.map(moveText).join(" · "), unit: null, claimId: "model.deterministic" }),
      observable({ id: "graphPath", label: "Shortest path in the graph", value: pathText(path, edges), unit: null, claimId: "model.deterministic" }),
      observable({ id: "ties", label: "Other ways with the same movement", value: voiceLeading.ties, unit: null, claimId: "model.deterministic", precision: 0 }),
    ],
    trace: voiceLeading.moves.flatMap((move) => [
      { x: 0, y: move.from, series: `Voice starting on ${noteName(move.from)}` },
      { x: 1, y: move.from + move.semitones, series: `Voice starting on ${noteName(move.from)}` },
    ]),
    visualKind: "network",
    annotation: "Only these six triads belong to the graph, and voices may cross octaves freely. Register, doubling, fingering and harmonic function are left out.",
    traceAxes: axes("Chord (0 = first, 1 = second)", null, "Pitch above C", "semitones"),
  });
}

/** A triad whose strength is partly spread evenly over all pitch classes, and the chord labels it matches best. */
export function rankedChords(factors: Factors) {
  const root = Math.round(readNumber(factors, "root"));
  const quality: TriadQuality = readString(factors, "quality") === "minor" ? "minor" : "major";
  const ambiguity = readNumber(factors, "ambiguity");
  const triad = triadPitchClasses(root, quality);
  const chroma = pitchClassNames.map((_, pitchClass) => (triad.includes(pitchClass) ? (1 - ambiguity) / 3 : 0) + ambiguity / 12);
  const ranked = scoreChords(chroma)
    // Rounding keeps equal scores equal, so that ties are ordered by name.
    .map(({ label, score }) => ({ label, score: Math.round(score * 1e9) / 1e9 }))
    .sort((left, right) => right.score - left.score || left.label.localeCompare(right.label));
  return { name: `${noteName(root)} ${quality}`, triad, chroma, ranked };
}

export function evaluateChordHypotheses(factors: Factors): EvaluationOutput {
  const { chroma, ranked } = rankedChords(factors);
  const labelled = (position: number): string => {
    const { label, score } = ranked[position];
    const tied = ranked.filter((candidate) => candidate.score === score).length - 1;
    return `${label} · ${score.toFixed(2)}${tied > 0 ? ` (tied with ${tied} others)` : ""}`;
  };
  const chord = (position: number, label: string) => (
    observable({ id: `chord${position + 1}`, label, value: labelled(position), unit: null, claimId: "heuristic.transparent" })
  );
  return result({
    headline: "Best-matching label",
    result: `${ranked[0].label}, score ${ranked[0].score.toFixed(2)}`,
    observables: [
      chord(0, "First label and score"),
      observable({ id: "gap", label: "Gap between first and second score", value: ranked[0].score - ranked[1].score, unit: null, claimId: "heuristic.transparent", precision: 3 }),
      chord(1, "Second label and score"),
      chord(2, "Third label and score"),
    ],
    trace: chroma.map((strength, pitchClass) => ({ x: pitchClass, y: strength, series: "Chroma" })),
    visualKind: "spectrum",
    annotation: "Scores run from 0 to 1. The templates give the root 1, the third 0.8, the fifth 0.7 and every other note 0.05; the no-chord score is higher the more evenly the strength is spread. Inversion, voicing and harmonic function are left out.",
    traceAxes: axes("Pitch class (0 = C)", null, "Share of strength", null),
    provenance: SYNTHETIC_PROVENANCE,
  });
}
