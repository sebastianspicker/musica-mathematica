import { describe, expect, it } from "vitest";
import { defaultFactorsFor, type FactorValue } from "../../curriculum/contracts";
import { createCurriculumRegistry } from "../../curriculum/registry";
import { probabilityFormDomain } from "./index";

const { evaluatorFor, presentationFor, lessonById } = createCurriculumRegistry([probabilityFormDomain]);

const factorsFor = (id: string, changes: Record<string, FactorValue> = {}) => {
  const lesson = lessonById("probability-form", id);
  if (!lesson) throw new Error(`Missing lesson ${id}`);
  return { ...defaultFactorsFor(lesson), ...changes };
};
const evaluate = (id: string, changes: Record<string, FactorValue> = {}) => evaluatorFor("probability-form", id)(factorsFor(id, changes));
const reading = (id: string, observableId: string, changes: Record<string, FactorValue> = {}) => (
  evaluate(id, changes).observables.find((observable) => observable.id === observableId)?.value
);

describe("probability-form evaluators", () => {
  it("counts A as 1 and prints the sequence it counted", () => {
    expect(reading("seeded-chance", "sequence")).toHaveLength(16);
    for (const id of ["seeded-chance", "markov-memory"]) {
      const share = reading(id, id === "seeded-chance" ? "observed" : "observedA");
      const events = evaluate(id).trace.map((point) => point.y);
      expect(share).toBe(events.reduce((sum, event) => sum + event, 0) / events.length);
    }
    const letters = String(reading("seeded-chance", "sequence"));
    expect(letters.split("").map((letter) => (letter === "A" ? 1 : 0))).toEqual(evaluate("seeded-chance").trace.map((point) => point.y));
  });

  it("makes A common when its probability is high, in both lessons that draw it", () => {
    for (const [id, observableId] of [["seeded-chance", "observed"], ["entropy-surprisal-form", "observedA"]]) {
      expect(reading(id, observableId, { probability: 0.95, length: 128 })).toBeGreaterThan(0.85);
      expect(reading(id, observableId, { probability: 0.05, length: 128 })).toBeLessThan(0.15);
    }
  });

  it("subtracts the probability from the observed share and cuts long sequences at 32 letters", () => {
    expect(reading("seeded-chance", "aCount")).toBe(11);
    expect(reading("seeded-chance", "difference")).toBe(0.188);
    expect(reading("seeded-chance", "sequence", { length: 128 })).toMatch(/^[AB]{32}…$/);
  });

  it("starts the chain in A and lengthens runs with the stay probability", () => {
    expect(evaluate("markov-memory").trace[0].y).toBe(1);
    expect(reading("markov-memory", "longestRun", { stayProbability: 0.95 })).toBeGreaterThan(Number(reading("markov-memory", "longestRun", { stayProbability: 0.5 })));
    expect(reading("markov-memory", "transitions", { stayProbability: 0.95 })).toBeLessThan(Number(reading("markov-memory", "transitions", { stayProbability: 0.05 })));
    expect(reading("markov-memory", "longRunShare", { stayProbability: 0.95 })).toBeCloseTo(0.5, 9);
  });

  it("measures runs on the sequence itself", () => {
    const events = evaluate("markov-memory").trace.map((point) => (point.y === 1 ? "A" : "B")).join("");
    const runs = events.match(/A+|B+/g) ?? [];

    expect(reading("markov-memory", "transitions")).toBe(runs.length - 1);
    expect(reading("markov-memory", "longestRun")).toBe(Math.max(...runs.map((run) => run.length)));
    expect(reading("markov-memory", "meanRun")).toBeCloseTo(32 / runs.length, 12);
  });

  it("reports entropy and the surprisal of the less likely event", () => {
    expect(reading("entropy-surprisal-form", "entropy", { probability: 0.5 })).toBe(1);
    // 0.25 log2 4 + 0.75 log2(4/3) = 0.5 + 0.311278; the rarer event carries 2 bits.
    expect(reading("entropy-surprisal-form", "entropy", { probability: 0.25 })).toBeCloseTo(0.811278, 6);
    expect(reading("entropy-surprisal-form", "rareSurprisal", { probability: 0.25 })).toBeCloseTo(2, 12);
    expect(reading("entropy-surprisal-form", "rareSurprisal", { probability: 0.75 })).toBeCloseTo(2, 12);
  });

  it("takes the empirical entropy from the drawn sequence, so the seed matters", () => {
    const seeds = Array.from({ length: 8 }, (_, seed) => ({ share: Number(reading("entropy-surprisal-form", "observedA", { seed })), bits: Number(reading("entropy-surprisal-form", "empiricalEntropy", { seed })) }));

    expect(new Set(seeds.map((seed) => seed.bits)).size).toBeGreaterThan(1);
    for (const { share, bits } of seeds) expect(bits).toBeCloseTo(-share * Math.log2(share) - (1 - share) * Math.log2(1 - share), 12);
  });
});

describe("probability-form drawings and sounds", () => {
  const present = (id: string) => {
    const presentation = presentationFor("probability-form", id);
    if (!presentation) throw new Error(`Missing presentation ${id}`);
    return presentation;
  };
  const cellsOf = (id: string, changes: Record<string, FactorValue> = {}) => {
    const figure = present(id).figure(factorsFor(id, changes));
    if (figure.kind !== "strip") throw new Error("Expected a strip");
    return figure;
  };

  it.each(["seeded-chance", "markov-memory", "entropy-surprisal-form"])("draws and plays the events of %s in the same order", (id) => {
    const { cells, states, timing } = cellsOf(id);
    const played = present(id).sound(factorsFor(id), 8).events ?? [];

    expect(cells).toEqual(evaluate(id).trace.map((point) => point.y));
    expect(states[1]).toBe("A");
    expect(timing).toEqual({ secondsPerUnit: 0.25, loop: cells.length });
    expect(played).toHaveLength(32);
    played.forEach((event, index) => {
      expect(event.at).toBe(index * 0.25);
      expect(event.frequencyHz).toBe(cells[index % cells.length] === 1 ? 660 : 440);
    });
  });

  it("draws a long sequence whole but plays only its first 32 events", () => {
    const figure = cellsOf("seeded-chance", { length: 128 });

    expect(figure.cells).toHaveLength(128);
    expect(figure.timing?.loop).toBe(32);
    expect(figure.description).toContain("Playback covers the first 32.");
  });

  it("puts the probability of repeating on the diagonal of the table", () => {
    const { companion } = cellsOf("markov-memory", { stayProbability: 0.75 });
    expect(companion).toEqual({ type: "matrix", rows: [[0.75, 0.25], [0.25, 0.75]] });
  });

  it("places the chosen point on the entropy curve", () => {
    const { companion } = cellsOf("entropy-surprisal-form", { probability: 0.5 });
    if (companion.type !== "curve") throw new Error("Expected a curve");
    expect(companion.at).toEqual({ x: 0.5, y: 1 });
    expect(companion.points[0]).toEqual({ x: 0, y: 0 });
    expect(companion.points.at(-1)).toEqual({ x: 1, y: 0 });
    expect(companion.points[25]).toEqual({ x: 0.5, y: 1 });
  });
});
