import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { curriculumRegistry } from "../curriculum/catalog";
import { defaultFactorsFor, type FactorValue, type LessonDefinition } from "../curriculum/contracts";
import { runCaption } from "../ui/format";
import type { FigureRun } from "../ui/figures/geometry";
import { linesOf, roundTicks, sharedAxis, spacedTicks } from "../ui/figures/geometry";
import { LessonFigure } from "../ui/figures/LessonFigure";

const lessons = curriculumRegistry.catalog.flatMap((domain) => domain.lessons);
const lessonNamed = (id: string): LessonDefinition => lessons.find((lesson) => lesson.id === id)!;

function run(lesson: LessonDefinition, changes: Readonly<Record<string, FactorValue>>, label: string, recorded: boolean): FigureRun {
  const factors = { ...defaultFactorsFor(lesson), ...changes };
  const factor = lesson.factors.find(({ id }) => id === lesson.suggestedChange.factorId)!;
  return { label, caption: runCaption(factor, factors[factor.id]), recorded, figure: curriculumRegistry.presentationFor(lesson.domainId, lesson.id)!.figure(factors) };
}

type Changes = Readonly<Record<string, FactorValue>>;
const suggested = (lesson: LessonDefinition): Changes => ({ [lesson.suggestedChange.factorId]: lesson.suggestedChange.value });

const edges = (lesson: LessonDefinition): readonly Changes[] => lesson.factors.flatMap((factor): Changes[] => {
  if (factor.kind === "number") return [{ [factor.id]: factor.min }, { [factor.id]: factor.max }];
  return factor.kind === "select" ? factor.options.map((option) => ({ [factor.id]: option.value })) : [{ [factor.id]: true }, { [factor.id]: false }];
});

const coordinates = (markup: string): number[] => [...markup.matchAll(/ (?:x|y|x1|x2|y1|y2|cx|cy|r|width|height|stroke-width)="([^"]*)"/g)].map((match) => Number(match[1]));

describe.each(lessons.map((lesson) => [lesson.id, lesson] as const))("drawing of %s", (_id, lesson) => {
  it("has finite coordinates and a description for every setting, alone and compared", () => {
    const baseline = run(lesson, {}, "Run A", true);
    for (const change of [suggested(lesson), ...edges(lesson)]) {
      const markup = renderToStaticMarkup(<LessonFigure runs={[baseline, run(lesson, change, "Run B", false)]} width={760} />);
      expect(markup).not.toMatch(/NaN|Infinity|undefined/);
      expect(coordinates(markup).every(Number.isFinite), JSON.stringify(change)).toBe(true);
      expect(markup).toContain('role="img"');
      expect(markup).toContain("Run B, preview:");
    }
  });

  it("marks the changed run in the second colour, and nothing when both runs are the same", () => {
    const baseline = run(lesson, {}, "Run A", true);
    const changed = renderToStaticMarkup(<LessonFigure runs={[baseline, run(lesson, suggested(lesson), "Run B", true)]} width={760} />);
    const alone = renderToStaticMarkup(<LessonFigure runs={[baseline]} width={760} />);

    expect(changed).toMatch(/mm-(?:stroke|fill)-accent/);
    expect(alone).not.toContain("accent");
    const repeated = renderToStaticMarkup(<LessonFigure runs={[baseline, { ...baseline, label: "Run B", recorded: false }]} width={760} />);
    expect(repeated, "a second run with the same settings").not.toContain("accent");
  });

  it("shows no result before the prediction is committed", () => {
    const { figure } = run(lesson, {}, "Run A", true);
    const markup = renderToStaticMarkup(<LessonFigure empty runs={[run(lesson, {}, "Run A", true)]} width={360} />);

    expect(markup).not.toContain(figure.description);
    expect(markup).not.toContain("Run A");
    expect(markup).not.toContain("mm-fill-ink");
  });
});

describe("lesson drawings", () => {
  it("draws beats half a second apart at 120 BPM and dashes them until the run is recorded", () => {
    const lesson = lessonNamed("from-bpm-to-period");
    const { figure } = run(lesson, { bpm: 120 }, "Run B", false);
    if (figure.kind !== "lanes") throw new Error("Expected time lanes.");
    expect(figure.lanes[0].events.slice(0, 4).map((event) => event.at)).toEqual([0, 0.5, 1, 1.5]);

    const preview = renderToStaticMarkup(<LessonFigure runs={[run(lesson, {}, "Run A", true), run(lesson, { bpm: 120 }, "Run B", false)]} width={760} />);
    const recorded = renderToStaticMarkup(<LessonFigure runs={[run(lesson, {}, "Run A", true), run(lesson, { bpm: 120 }, "Run B", true)]} width={760} />);
    expect(preview).toContain('stroke-dasharray="7 4"');
    expect(recorded).not.toContain('stroke-dasharray="7 4"');
  });

  it.each(["lock-in-and-order", "time-varying-timbre"])("dashes a curve only until its run is recorded: %s", (id) => {
    const lesson = lessonNamed(id);
    const curves = (runs: readonly FigureRun[]) => [...renderToStaticMarkup(<LessonFigure runs={runs} width={760} />).matchAll(/<path class="mm-stroke-(?:ink|accent)" d="M[^"]*" fill="none"[^>]*>/g)].map(([path]) => path.includes("stroke-dasharray"));
    expect(curves([run(lesson, {}, "Run A", false)])).not.toContain(false);
    expect(curves([run(lesson, {}, "Run A", true), run(lesson, suggested(lesson), "Run B", true)])).not.toContain(true);
  });

  it("enlarges an error by the same factor in both runs", () => {
    const lesson = lessonNamed("temperaments-and-commas");
    const markup = renderToStaticMarkup(<LessonFigure runs={[run(lesson, {}, "Run A", true), run(lesson, { divisions: 6 }, "Run B", true)]} width={760} />);
    expect([...markup.matchAll(/Enlarged: (\d+) cents/g)].map((match) => match[1])).toEqual(["120", "120"]);
  });

  it("names two runs that lie on one point together, and shows both hands where two phases meet", () => {
    const entropy = lessonNamed("entropy-surprisal-form");
    expect(renderToStaticMarkup(<LessonFigure runs={[run(entropy, {}, "Run A", true), run(entropy, { length: 4 }, "Run B", true)]} width={760} />)).toContain(">Run A, Run B</text>");
    const phase = lessonNamed("phase-on-the-circle");
    const met = renderToStaticMarkup(<LessonFigure runs={[run(phase, { elapsed: 0 }, "Run A", true)]} width={760} />);
    expect(met).toContain(">A and B meet</text>");
    expect(met.lastIndexOf(">B</text>")).toBeLessThan(met.lastIndexOf(">A</text>"));
  });

  it("fits every comparison on a screen of 1280 by 720 without smaller text", () => {
    for (const lesson of lessons) {
      const runs = [run(lesson, {}, "Run A", true), run(lesson, suggested(lesson), "Run B", true)];
      const [usual, low] = [Infinity, 374].map((room) => renderToStaticMarkup(<LessonFigure large room={room} runs={runs} width={690} />));
      const height = (markup: string) => Number(/viewBox="0 0 690 (\d+)"/.exec(markup)?.[1]);
      const smallest = (markup: string) => Math.min(...[...markup.matchAll(/font-size="([\d.]+)"/g)].map((match) => Number(match[1])));
      expect(height(low), lesson.id).toBeLessThanOrEqual(374);
      expect(smallest(low), lesson.id).toBe(smallest(usual));
    }
  });

  it("breaks a long setting after a comma first, and only then between words", () => {
    expect(linesOf("Cycle length 16 steps, Rotation 2 steps", 200, 13)).toEqual(["Cycle length 16 steps,", "Rotation 2 steps"]);
    expect(linesOf("Whole-tone tetrachord {0,2,4,6}", 170, 13)).toEqual(["Whole-tone tetrachord", "{0,2,4,6}"]);
    expect(linesOf("Rotation 2 steps", 200, 13)).toEqual(["Rotation 2 steps"]);
  });

  it("keeps only what is new in the second colour: 90 and 120 BPM share the first downbeat", () => {
    const lesson = lessonNamed("from-bpm-to-period");
    const markup = renderToStaticMarkup(<LessonFigure runs={[run(lesson, {}, "Run A", true), run(lesson, { bpm: 120 }, "Run B", true)]} width={760} />);
    const heads = [...markup.matchAll(/<circle class="mm-fill-(ink|accent)"/g)].map((match) => match[1]);
    expect(heads).toEqual(["ink", "ink", "ink", "ink", "accent", "accent", "accent"]);
  });

  it("names the states of a sequence correctly: a cell of 1 is A and stands on the upper row", () => {
    const lesson = lessonNamed("markov-memory");
    const markup = renderToStaticMarkup(<LessonFigure runs={[run(lesson, {}, "Run A", true)]} width={760} />);
    const firstCell = /<rect class="mm-fill-ink" x="[\d.]+" y="([\d.]+)"/.exec(markup);
    // The chain always starts in A.
    const labelY = (name: string) => Number(new RegExp(`y="([\\d.]+)" font-size="15" text-anchor="start">${name}</text>`).exec(markup)?.[1]);
    expect(Number(firstCell?.[1])).toBeLessThan(labelY("A"));
    expect(labelY("A")).toBeLessThan(labelY("B"));
  });

  it("puts both runs on one scale", () => {
    const axis = (min: number, max: number) => ({ label: "x", unit: null, min, max });
    expect(sharedAxis([axis(0, 10), axis(-5, 5)])).toMatchObject({ min: -5, max: 10 });
    expect(roundTicks(0, 4.444)).toEqual([0, 1, 2, 3, 4]);
    expect(roundTicks(-45, 45)).toEqual([-40, -20, 0, 20, 40]);
    expect(spacedTicks([0, 1, 2, 3, 4], (tick) => [tick * 10 - 4, tick * 10 + 4], 5)).toEqual([0, 2, 4]);
    // The last label is the widest, because it carries the unit.
    expect(spacedTicks([0, 1, 2, 3, 4], (tick) => [tick * 10 - (tick === 4 ? 18 : 3), tick * 10 + 3], 2)).toEqual([0, 1, 4]);
  });
});
