import { describe, expect, it } from "vitest";
import { curriculumRegistry } from "./catalog";
import { defaultFactorsFor, type FactorValue, type LessonDefinition } from "./contracts";

const lessons = curriculumRegistry.catalog.flatMap((domain) => domain.lessons);
const evaluate = (lesson: LessonDefinition, factors: Record<string, FactorValue>) => curriculumRegistry.evaluatorFor(lesson.domainId, lesson.id)(factors);

/** Defaults, each factor at both ends, and everything at its far end. */
function settingsFor(lesson: LessonDefinition): Record<string, FactorValue>[] {
  const defaults = defaultFactorsFor(lesson);
  const single = lesson.factors.flatMap((factor) => {
    if (factor.kind === "number") return [factor.min, factor.max].map((value) => ({ ...defaults, [factor.id]: value }));
    if (factor.kind === "select") return factor.options.map((option) => ({ ...defaults, [factor.id]: option.value }));
    return [{ ...defaults, [factor.id]: !factor.defaultValue }];
  });
  const extreme = (end: "min" | "max") => Object.fromEntries(lesson.factors.map((factor) => [
    factor.id, factor.kind === "number" ? factor[end] : factor.kind === "select" ? factor.options.at(end === "min" ? 0 : -1)?.value ?? factor.defaultValue : end === "max",
  ]));
  return [defaults, ...single, extreme("min"), extreme("max")];
}

describe.each(lessons)("$domainId/$id", (lesson) => {
  const defaults = defaultFactorsFor(lesson);

  it("moves a key reading with the change its experiment suggests", () => {
    const { factorId, value } = lesson.suggestedChange;
    const before = evaluate(lesson, defaults).observables;
    const after = evaluate(lesson, { ...defaults, [factorId]: value }).observables;
    const reading = (observables: typeof before, id: string) => observables.find((observable) => observable.id === id);

    expect(lesson.keyObservableIds.length).toBeGreaterThan(0);
    for (const id of lesson.keyObservableIds) expect(reading(before, id), id).toBeDefined();
    expect(lesson.keyObservableIds.some((id) => reading(before, id)?.value !== reading(after, id)?.value)).toBe(true);
  });

  it("asks different questions at Perform and Transfer", () => {
    expect(lesson.performPrompt).not.toBe(lesson.transferPrompt);
  });

  it("gives every reading its own id", () => {
    const ids = evaluate(lesson, defaults).observables.map((observable) => observable.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("draws and plays every setting, the same way each time", () => {
    const presentation = curriculumRegistry.presentationFor(lesson.domainId, lesson.id);
    if (!presentation) throw new Error("This lesson has no presentation.");
    for (const factors of settingsFor(lesson)) {
      const figure = presentation.figure(factors);
      expect(figure.description.length).toBeGreaterThan(20);
      expect(presentation.figure(factors)).toEqual(figure);
      const sound = presentation.sound(factors, lesson.protocol.durationSeconds);
      expect(presentation.sound(factors, lesson.protocol.durationSeconds)).toEqual(sound);
    }
  }, 30_000);
});

it("cites a source wherever a lesson claims an empirical context", () => {
  for (const lesson of lessons) {
    if (lesson.claimIds.includes("literature.context")) expect(lesson.sourceIds, lesson.id).not.toEqual([]);
  }
});
