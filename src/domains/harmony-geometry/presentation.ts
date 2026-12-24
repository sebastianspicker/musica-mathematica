/** Drawings and sounds of the harmony-and-geometry lessons, computed from the same model as their results. */
import type { LessonPresentation, SoundEvent } from "../../curriculum/presentation";
import { pitchClassNames } from "../../shared/harmony/chroma";
import { pitchClassHz, score, tone } from "../support/sound";
import {
  chordProximity,
  moveText,
  noteName,
  noteNames,
  pathText,
  pitchClassTransformation,
  rankedChords,
  semitoneText,
} from "./evaluators";

/** Notes of a chord sounding together; pitches count semitones from middle C. */
const chord = (at: number, duration: number, pitches: readonly number[]): SoundEvent[] => (
  pitches.map((pitch) => tone(at, duration, pitchClassHz(pitch), 0.25))
);

export const pitchClassSymmetryPresentation: LessonPresentation = {
  figure: (factors) => {
    const { source, transformed, inverted, index } = pitchClassTransformation(factors);
    return {
      kind: "circle",
      description: `Twelve pitch classes on a circle, clockwise from C. The source ${noteNames(source)} becomes ${noteNames(transformed)}, ${inverted ? `mirrored with index ${index}` : `turned by ${semitoneText(index)}`}.`,
      steps: 12,
      stepLabels: pitchClassNames,
      groups: [
        { label: "Source", role: "source", shape: "polygon", positions: source.map((pitchClass) => pitchClass / 12) },
        { label: inverted ? "Inverted" : "Transposed", role: "result", shape: "polygon", positions: transformed.map((pitchClass) => pitchClass / 12) },
      ],
    };
  },
  sound: (factors, seconds) => {
    const { source, images, mapped, inverted } = pitchClassTransformation(factors);
    const half = seconds / 2;
    const step = half / 8;
    const arpeggioAndChord = (start: number, pitches: readonly number[]): SoundEvent[] => [
      ...pitches.map((pitch, index) => tone(start + index * step, step, pitchClassHz(pitch), 0.5)),
      ...chord(start + pitches.length * step, half - pitches.length * step, pitches),
    ];
    return score(
      `${noteNames(source)} one after another and together, then ${noteNames(mapped)} in the same way.${inverted ? " Every rising step now falls." : ""}`,
      [...arpeggioAndChord(0, source), ...arpeggioAndChord(half, images)],
      seconds,
    );
  },
};

const latticeNodes = [
  { id: "Dm", x: 0, y: 1, label: "Dm" },
  { id: "F", x: 1, y: 0, label: "F" },
  { id: "Am", x: 2, y: 1, label: "Am" },
  { id: "C", x: 3, y: 0, label: "C" },
  { id: "Em", x: 4, y: 1, label: "Em" },
  { id: "G", x: 5, y: 0, label: "G" },
] as const;

/** The notes shared by neighbouring triads, so that every triangle has its own three at its corners. */
const latticeCorners = [
  ...["D", "A", "E", "B"].map((label, index) => ({ x: index * 2 - 1, y: 1, label })),
  ...["F", "C", "G", "D"].map((label, index) => ({ x: index * 2, y: 0, label })),
];

export const voiceLeadingPresentation: LessonPresentation = {
  figure: (factors) => {
    const { chordA, chordB, oneNote, edges, voiceLeading, path } = chordProximity(factors);
    return {
      kind: "lattice",
      description: `Six triads linked by ${oneNote ? "one-note changes" : "steps of a fifth"}. Path: ${pathText(path, edges)}. Voices from ${chordA} to ${chordB}: ${voiceLeading.moves.map(moveText).join("; ")}.`,
      nodes: latticeNodes,
      corners: latticeCorners,
      edges: edges.map(({ from, to, operation }) => ({ from, to, label: operation })),
      path,
      moves: voiceLeading.moves.map((move) => ({ from: noteName(move.from), to: noteName(move.to), semitones: move.semitones })),
    };
  },
  sound: (factors, seconds) => {
    const { chordA, chordB, voiceLeading } = chordProximity(factors);
    const length = seconds / 4;
    const before = voiceLeading.moves.map((move) => move.from);
    const after = voiceLeading.moves.map((move) => move.from + move.semitones);
    return score(
      `${chordA}, then ${chordB} reached by the smallest movement: ${semitoneText(voiceLeading.distance)} in total. Played twice.`,
      [before, after, before, after].flatMap((pitches, index) => chord(index * length, length, pitches)),
      seconds,
    );
  },
};

export const chordHypothesesPresentation: LessonPresentation = {
  figure: (factors) => {
    const { name, triad, chroma, ranked } = rankedChords(factors);
    const others = chroma.filter((_, pitchClass) => !triad.includes(pitchClass));
    return {
      kind: "stems",
      description: `Strength of the 12 pitch classes for ${name}: ${chroma[triad[0]].toFixed(3)} each in ${noteNames(triad)} and ${others[0].toFixed(3)} in every other. Best label: ${ranked[0].label}, score ${ranked[0].score.toFixed(2)}.`,
      x: { label: "Pitch class", unit: null, min: 0, max: 11, ticks: pitchClassNames.map((_, pitchClass) => pitchClass) },
      y: { label: "Share of strength", unit: null, min: 0, max: 0.35 },
      series: [{ label: "Chroma", stems: chroma.map((strength, pitchClass) => ({ x: pitchClass, y: strength, label: pitchClassNames[pitchClass] })) }],
    };
  },
  sound: (factors, seconds) => {
    const { name, chroma } = rankedChords(factors);
    const length = seconds / 4;
    return score(
      `The 12 pitch classes together, each at its share of the strength, for ${name}. Played four times.`,
      [0, 1, 2, 3].flatMap((round) => chroma.flatMap((strength, pitchClass) => (
        strength > 0 ? [tone(round * length, length, pitchClassHz(pitchClass), 0.9 * strength)] : []
      ))),
      seconds,
    );
  },
};
