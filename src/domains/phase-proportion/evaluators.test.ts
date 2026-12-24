import { describe, expect, it } from "vitest";
import { defaultFactorsFor, type LessonDefinition } from "../../curriculum/contracts";
import { createCurriculumRegistry } from "../../curriculum/registry";
import { phaseProportionDomain } from "./index";
import { circularPhaseDifference, normalizeCircularPhase } from "./model";

const { evaluatorFor, presentationFor } = createCurriculumRegistry([phaseProportionDomain]);

const lessonNamed = (id: string): LessonDefinition => {
  const selected = phaseProportionDomain.definition.lessons.find((candidate) => candidate.id === id);
  if (!selected) throw new Error(`Missing lesson ${id}`);
  return selected;
};

const value = (output: ReturnType<ReturnType<typeof evaluatorFor>>, id: string) => (
  output.observables.find((observable) => observable.id === id)?.value
);

describe("phase-proportion evaluators", () => {
  it("converts tempo to beat and bar length as 60 / bpm", () => {
    const output = evaluatorFor("phase-proportion", "from-bpm-to-period")({ bpm: 120, beatsPerBar: 4 });

    expect(value(output, "period")).toBeCloseTo(0.5, 12);
    expect(value(output, "barDuration")).toBeCloseTo(2, 12);
    expect(output.trace.map((point) => point.y)).toEqual([0, 0.5, 1, 1.5, 2]);
  });

  it.each([
    { pulseA: 3, pulseB: 2, meets: 60 / 90, subdivisions: 6, meetings: 1 },
    { pulseA: 4, pulseB: 2, meets: 60 / 90 / 2, subdivisions: 4, meetings: 2 },
    { pulseA: 6, pulseB: 4, meets: 60 / 90 / 2, subdivisions: 12, meetings: 2 },
    { pulseA: 12, pulseB: 12, meets: 60 / 90 / 12, subdivisions: 12, meetings: 12 },
  ])("lets $pulseA:$pulseB meet as often as the greatest common divisor", ({ pulseA, pulseB, meets, subdivisions, meetings }) => {
    const output = evaluatorFor("phase-proportion", "polyrhythm-return-times")({ pulseA, pulseB, bpm: 90 });

    expect(value(output, "returnSeconds")).toBeCloseTo(meets, 12);
    expect(value(output, "lcm")).toBe(subdivisions);
    expect(value(output, "gcd")).toBe(meetings);
    expect(value(output, "cycleSeconds")).toBeCloseTo(60 / 90, 12);
    const layerB = new Set(output.trace.filter((point) => point.series === "Layer B").map((point) => point.x));
    expect(output.trace.filter((point) => point.series === "Layer A" && layerB.has(point.x))).toHaveLength(meetings);
  });

  it("opens the circle lesson on a difference that ordinary subtraction gets wrong", () => {
    const output = evaluatorFor("phase-proportion", "phase-on-the-circle")(defaultFactorsFor(lessonNamed("phase-on-the-circle")));

    expect(value(output, "phaseA")).toBeCloseTo(0.8, 9);
    expect(value(output, "phaseB")).toBeCloseTo(0.2, 9);
    expect(value(output, "phaseDifference")).toBeCloseTo(0.4, 9);
  });

  it("measures the signed shortest way from the first phase to the second", () => {
    expect(circularPhaseDifference(0.1, 0.3)).toBeCloseTo(0.2, 12);
    expect(circularPhaseDifference(0.9, 0.1)).toBeCloseTo(0.2, 12);
    expect(circularPhaseDifference(0.1, 0.9)).toBeCloseTo(-0.2, 12);
    const rounding = evaluatorFor("phase-proportion", "phase-on-the-circle")({ periodA: 0.25, periodB: 2.75, elapsed: 1.1, offset: 0 });
    expect(Object.is(value(rounding, "phaseDifference"), 0)).toBe(true);
  });

  it("snaps phases that round to a full cycle back to zero", () => {
    expect(normalizeCircularPhase(1 - 1e-13)).toBe(0);
    expect(normalizeCircularPhase(-1e-13)).toBe(0);
    expect(normalizeCircularPhase(0.5)).toBe(0.5);
    const output = evaluatorFor("phase-proportion", "phase-on-the-circle")({ periodA: 0.2, periodB: 1, elapsed: 0.6, offset: 0 });
    expect(output.observables.find((observable) => observable.id === "phaseA")?.value).toBe(0);
  });
});

describe("phase-proportion drawings and sounds", () => {
  it("never shows a phase of 1, which is the start of the cycle again", () => {
    const factors = { periodA: 1, periodB: 1.05, elapsed: 1.9, offset: 0.19 };
    expect(value(evaluatorFor("phase-proportion", "phase-on-the-circle")(factors), "phaseB")).toBe(0);
    expect(presentationFor("phase-proportion", "phase-on-the-circle")?.figure(factors).description).toContain("B at 0.000");
  });

  it("speaks of a bar of one beat correctly", () => {
    expect(presentationFor("phase-proportion", "from-bpm-to-period")?.figure({ bpm: 60, beatsPerBar: 1 }).description).toContain("a bar line on every beat.");
  });

  const present = (id: string) => {
    const presentation = presentationFor("phase-proportion", id);
    if (!presentation) throw new Error(`Missing presentation ${id}`);
    return presentation;
  };
  const onsets = (id: string, factors: Record<string, number>, frequencyHz?: number) => (
    present(id).sound(factors, 8).events?.filter((event) => frequencyHz === undefined || event.frequencyHz === frequencyHz).map((event) => event.at)
  );

  it("draws and plays 120 BPM as one beat every half second with an accent on each bar", () => {
    const factors = { bpm: 120, beatsPerBar: 4 };
    const figure = present("from-bpm-to-period").figure(factors);
    const times = Array.from({ length: 16 }, (_, index) => index / 2);

    expect(onsets("from-bpm-to-period", factors)).toEqual(times);
    if (figure.kind !== "lanes") throw new Error("Expected lanes");
    expect(figure.lanes[0].events.map((event) => event.at)).toEqual(times);
    expect(figure.lanes[0].events.filter((event) => event.weight === 1).map((event) => event.at)).toEqual([0, 2, 4, 6]);
  });

  it("marks exactly the points where both layers of a polyrhythm meet", () => {
    const figure = present("polyrhythm-return-times").figure({ pulseA: 6, pulseB: 4, bpm: 60 });

    if (figure.kind !== "lanes") throw new Error("Expected lanes");
    for (const lane of figure.lanes) expect(lane.events.filter((event) => event.weight === 1).map((event) => event.at)).toEqual([0, 0.5]);
  });

  it("starts B by its offset, so the clicks agree with the drawn phase", () => {
    const factors = { periodA: 1, periodB: 2, elapsed: 1.5, offset: 0.25 };

    expect(onsets("phase-on-the-circle", factors, 660)).toEqual([1.5, 3.5, 5.5, 7.5]);
    const figure = present("phase-on-the-circle").figure(factors);
    if (figure.kind !== "circle") throw new Error("Expected a circle");
    expect(figure.groups.map((group) => group.positions[0])).toEqual([0.5, 0]);
  });
});
