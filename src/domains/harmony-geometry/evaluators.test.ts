import { describe, expect, it } from "vitest";
import type { FactorValue } from "../../curriculum/contracts";
import { createCurriculumRegistry } from "../../curriculum/registry";
import { harmonyGeometryDomain } from "./index";
import { minimalVoiceLeading } from "./model";

const { evaluatorFor, presentationFor } = createCurriculumRegistry([harmonyGeometryDomain]);

type Factors = Record<string, FactorValue>;
const evaluate = (id: string, factors: Factors) => evaluatorFor("harmony-geometry", id)(factors);
const value = (output: ReturnType<typeof evaluate>, id: string) => (
  output.observables.find((observable) => observable.id === id)?.value
);
const present = (id: string) => {
  const presentation = presentationFor("harmony-geometry", id);
  if (!presentation) throw new Error(`Missing presentation ${id}`);
  return presentation;
};
/** Sounding pitches at one moment, in semitones from middle C. */
const pitchesAt = (id: string, factors: Factors, at: number) => (
  (present(id).sound(factors, 8).events ?? []).filter((event) => event.at === at)
    .map((event) => Math.round(12 * Math.log2(event.frequencyHz / 261.6256)) + 0)
);

describe("pitch-class symmetry", () => {
  const transform = (set: string, axis: number, invert: boolean) => evaluate("pitch-class-symmetry", { set, axis, invert });

  it.each([
    ["major", 0, true, "C F A♭ (0, 5, 8)", "C → C · E → A♭ · G → F", "no"],
    ["major", 5, true, "C♯ F B♭ (1, 5, 10)", "C → F · E → C♯ · G → B♭", "no"],
    ["major", 7, false, "D G B (2, 7, 11)", "C → G · E → B · G → D", "no"],
    ["whole-tone", 6, true, "C D E F♯ (0, 2, 4, 6)", "C → F♯ · D → E · E → D · F♯ → C", "yes"],
    ["quartal", 10, true, "C F B♭ (0, 5, 10)", "C → B♭ · F → F · B♭ → C", "yes"],
  ])("sends %s with n = %i, inverted %s, to sorted named notes", (set, axis, invert, notes, mapping, same) => {
    const output = transform(set, axis, invert);

    expect(value(output, "transformed")).toBe(notes);
    expect(value(output, "mapping")).toBe(mapping);
    expect(value(output, "sameSet")).toBe(same);
  });

  it.each([
    ["major", "⟨0 0 1 1 1 0⟩"],
    ["whole-tone", "⟨0 3 0 2 0 1⟩"],
    ["quartal", "⟨0 1 0 0 2 0⟩"],
  ])("counts the same intervals in %s before and after", (set, vector) => {
    const output = transform(set, 5, true);

    expect(value(output, "sourceVector")).toBe(vector);
    expect(value(output, "transformedVector")).toBe(vector);
  });

  it("draws both sets as steps of the circle", () => {
    const figure = present("pitch-class-symmetry").figure({ set: "major", axis: 5, invert: true });

    if (figure.kind !== "circle") throw new Error("Expected a circle");
    expect(figure.groups.map((group) => group.positions.map((position) => position * 12))).toEqual([[0, 4, 7], [1, 5, 10]]);
  });

  it("lets a transposition rise in parallel and an inversion mirror the direction", () => {
    const chordAt = 5.5;
    expect(pitchesAt("pitch-class-symmetry", { set: "major", axis: 7, invert: false }, 1.5)).toEqual([0, 4, 7]);
    expect(pitchesAt("pitch-class-symmetry", { set: "major", axis: 7, invert: false }, chordAt)).toEqual([7, 11, 14]);
    expect(pitchesAt("pitch-class-symmetry", { set: "major", axis: 7, invert: true }, chordAt)).toEqual([7, 3, 0]);
  });
});

describe("Tonnetz and voice leading", () => {
  const between = (chordA: string, chordB: string, metric = "tonnetz") => evaluate("tonnetz-and-voice-leading", { chordA, chordB, metric });

  it.each([
    ["C", "Am", 2, "C stays · E stays · G → A, up 2 semitones"],
    ["C", "G", 3, "C → B, down 1 semitone · E → D, down 2 semitones · G stays"],
    ["C", "Dm", 5, "C → D, up 2 semitones · E → F, up 1 semitone · G → A, up 2 semitones"],
    ["C", "Em", 1, "C → B, down 1 semitone · E stays · G stays"],
    ["C", "C", 0, "C stays · E stays · G stays"],
  ])("moves the voices from %s to %s by %i semitones", (chordA, chordB, distance, moves) => {
    const output = between(chordA, chordB);

    expect(value(output, "distance")).toBe(distance);
    expect(value(output, "moves")).toBe(moves);
  });

  it("counts other voice leadings with the same total", () => {
    // Down 2 + 2 + 2, or G up to A, B up to C and D up to F: 2 + 1 + 3.
    expect(value(between("G", "F"), "distance")).toBe(6);
    expect(value(between("G", "F"), "ties")).toBe(1);
    expect(value(between("C", "Am"), "ties")).toBe(0);
    expect(minimalVoiceLeading([0, 4, 7], [0, 4, 7]).ties).toBe(0);
  });

  it.each([
    ["tonnetz", "Dm", "G", "Dm –R→ F –L→ Am –R→ C –L→ Em –R→ G", 5],
    ["tonnetz", "C", "G", "C –L→ Em –R→ G", 2],
    ["tonnetz", "C", "C", "C, no step needed", 0],
    ["chromatic", "F", "Em", "F –fifth→ C –fifth→ G –fifth→ Dm –fifth→ Am –fifth→ Em", 5],
    ["chromatic", "Am", "C", "Am –fifth→ Dm –fifth→ G –fifth→ C", 3],
  ])("names every step of the %s path from %s to %s", (metric, chordA, chordB, path, cost) => {
    const output = between(chordA, chordB, metric);

    expect(value(output, "graphPath")).toBe(path);
    expect(value(output, "graphCost")).toBe(cost);
  });

  it("draws only one-note changes that keep two notes and swap the third by L or R", () => {
    const notes: Record<string, number[]> = { C: [0, 4, 7], G: [7, 11, 2], F: [5, 9, 0], Am: [9, 0, 4], Em: [4, 7, 11], Dm: [2, 5, 9] };
    const figure = present("tonnetz-and-voice-leading").figure({ chordA: "C", chordB: "G", metric: "tonnetz" });
    if (figure.kind !== "lattice") throw new Error("Expected a lattice");
    const names = Object.keys(notes);
    const neighbours = names.flatMap((from, index) => names.slice(index + 1)
      .filter((to) => notes[from].filter((note) => notes[to].includes(note)).length === 2).map((to) => [from, to].sort().join()));

    expect(figure.edges.map((edge) => [edge.from, edge.to].sort().join()).sort()).toEqual(neighbours.sort());
    for (const edge of figure.edges) {
      // R links a major triad with the minor triad 3 semitones below its root, L with the one 4 above.
      const [major, minor] = edge.from.endsWith("m") ? [edge.to, edge.from] : [edge.from, edge.to];
      expect((notes[minor][0] - notes[major][0] + 12) % 12).toBe(edge.label === "R" ? 9 : 4);
    }
  });

  it("traces and plays each voice along its own shortest move", () => {
    const output = between("C", "G");

    expect(output.trace.map((point) => [point.x, point.y])).toEqual([[0, 0], [1, -1], [0, 4], [1, 2], [0, 7], [1, 7]]);
    const factors = { chordA: "C", chordB: "G", metric: "tonnetz" };
    expect(pitchesAt("tonnetz-and-voice-leading", factors, 0)).toEqual([0, 4, 7]);
    expect(pitchesAt("tonnetz-and-voice-leading", factors, 2)).toEqual([-1, 2, 7]);
  });
});

describe("chord hypotheses", () => {
  const rank = (ambiguity: number, root = 0, quality = "major") => evaluate("chord-hypotheses", { root, quality, ambiguity });

  it("scores a clean C major triad as the cosine with each template", () => {
    // Shared template energy over sqrt(3) x sqrt(2.1525): 2.5, 1.85 and 1.75.
    const output = rank(0);

    expect(value(output, "chord1")).toBe("C major · 0.98");
    expect(value(output, "chord2")).toBe("E minor · 0.73");
    expect(value(output, "chord3")).toBe("C minor · 0.69");
    expect(value(output, "gap")).toBeCloseTo(0.65 / Math.sqrt(3 * 2.1525), 8);
  });

  it("narrows the gap without letting another triad win", () => {
    // E minor: 1.85 x 0.18333 + 1.1 x 0.05 = 0.39417 over 0.35119 x 1.46714 = 0.51525.
    expect(value(rank(0.6), "chord1")).toBe("C major · 0.93");
    expect(value(rank(0.6), "chord2")).toBe("E minor · 0.77");
    expect(Number(value(rank(0.6), "gap"))).toBeLessThan(Number(value(rank(0.15), "gap")));
  });

  it("prefers no chord once the energy is nearly even, and admits ties", () => {
    expect(value(rank(0.9), "chord1")).toBe("No chord · 0.90");
    expect(value(rank(1), "chord1")).toBe("No chord · 1.00");
    expect(value(rank(1), "chord2")).toBe("A major · 0.58 (tied with 23 others)");
  });

  it("transposes with the root and follows the quality", () => {
    expect(value(rank(0, 11), "chord1")).toBe("B major · 0.98");
    expect(value(rank(0, 9, "minor"), "chord1")).toBe("A minor · 0.98");
  });

  it("draws and plays the chroma", () => {
    const factors = { root: 9, quality: "minor", ambiguity: 0.6 };
    const figure = present("chord-hypotheses").figure(factors);
    if (figure.kind !== "stems") throw new Error("Expected stems");
    const energy = figure.series[0].stems.map((stem) => stem.y);

    expect(energy.reduce((sum, share) => sum + share, 0)).toBeCloseTo(1, 12);
    expect(figure.series[0].stems.filter((stem) => stem.y > 0.1).map((stem) => stem.label)).toEqual(["C", "E", "A"]);
    expect(energy[0]).toBeCloseTo(0.4 / 3 + 0.05, 12);
    expect(pitchesAt("chord-hypotheses", factors, 0)).toHaveLength(12);
    expect(pitchesAt("chord-hypotheses", { ...factors, ambiguity: 0 }, 0)).toEqual([0, 4, 9]);
  });
});
