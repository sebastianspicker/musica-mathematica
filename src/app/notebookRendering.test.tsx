import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { curriculumRegistry } from "../curriculum/catalog";
import { defaultFactorsFor, type FactorValue, type LessonDefinition } from "../curriculum/contracts";
import { createTrialSnapshot } from "../learning/portfolio/aggregate";
import type { LessonAttemptV2, TrialSnapshotV2 } from "../learning/portfolio/schema";
import { lessonStages, type LessonStage } from "../learning/stages";
import { parseFactorNumber } from "../ui/workbench/FactorInspector";
import { createDrafts } from "./portfolio/drafts";
import { LessonWorkbenchController, type LessonWorkbenchControllerProps } from "./workbench/LessonWorkbenchController";

const bpmLesson = curriculumRegistry.defaultLesson;
const lessons = curriculumRegistry.catalog.flatMap((domain) => domain.lessons);

function trial(lesson: LessonDefinition, runIndex: number, changes: Readonly<Record<string, FactorValue>> = {}, note = ""): TrialSnapshotV2 {
  const factors = { ...defaultFactorsFor(lesson), ...changes };
  return createTrialSnapshot({ lesson, runIndex, factors, evaluation: curriculumRegistry.evaluatorFor(lesson.domainId, lesson.id)(factors), note, recordedAt: "2026-09-09T12:00:00.000Z" });
}

function attemptAt(stage: LessonStage, lesson: LessonDefinition = bpmLesson, trials: readonly TrialSnapshotV2[] = []): LessonAttemptV2 {
  return { version: 2, labId: lesson.domainId, lessonId: lesson.id, stage, trials, prediction: "My locked prediction", explanation: "My explanation text", performanceReflection: "My reflection text", transferResponse: "My transfer text", updatedAt: "2026-09-09T12:00:00.000Z" };
}

function page(attempt: LessonAttemptV2, lesson: LessonDefinition = bpmLesson, extra: Partial<LessonWorkbenchControllerProps> = {}): string {
  return renderToStaticMarkup(
    <LessonWorkbenchController attempt={attempt} curriculum={curriculumRegistry} debriefActions={<button type="button">Test action</button>} drafts={createDrafts(undefined, "portfolio")} lesson={lesson} onAttemptChange={vi.fn()} onPersistenceMessage={vi.fn()} onRestart={vi.fn()} {...extra} />,
  );
}

const suggested = (lesson: LessonDefinition) => ({ [lesson.suggestedChange.factorId]: lesson.suggestedChange.value });
const twoRuns = (lesson: LessonDefinition) => [trial(lesson, 0), trial(lesson, 1, suggested(lesson))];
/** Text without markup, as a reader meets it. */
const text = (markup: string): string => markup.replace(/<svg[\s\S]*?<\/svg>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replaceAll("&amp;", "&").replaceAll("&#x27;", "'");

describe("lesson page", () => {
  it.each(["orient", "predict"] as const)("shows no result, setting control or playback at %s", (stage) => {
    for (const lesson of lessons) {
      const markup = page(attemptAt(stage, lesson), lesson);
      const { figure } = curriculumRegistry.presentationFor(lesson.domainId, lesson.id)!;
      expect(markup, lesson.id).not.toContain(figure(defaultFactorsFor(lesson)).description);
      expect(markup).not.toContain("mm-run-table");
      expect(markup).not.toContain("mm-factor-inspector");
      expect(markup).not.toContain('aria-label="Playback"');
      expect(markup).toContain("The empty drawing of this lesson");
    }
  });

  it.each(lessonStages.slice(2))("shows each lesson's drawing of both runs outside any disclosure at %s", (stage) => {
    for (const lesson of lessons) {
      const markup = page(attemptAt(stage, lesson, twoRuns(lesson)), lesson);
      const beforeFigure = markup.slice(0, markup.indexOf('class="mm-figure"'));
      expect(markup, `${lesson.id} ${stage}`).toContain('class="mm-figure"');
      expect((beforeFigure.match(/<details/g) ?? []).length).toBe((beforeFigure.match(/<\/details>/g) ?? []).length);
      expect(markup).toContain("Run A: ");
      expect(markup).toContain("Run B: ");
      expect(markup).not.toMatch(/NaN|undefined|\[object/);
    }
  });

  it("puts the setting the task names first, and marks it as changed against the recorded run", () => {
    for (const lesson of lessons) {
      const markup = page(attemptAt("experiment", lesson), lesson);
      const label = lesson.factors.find(({ id }) => id === lesson.suggestedChange.factorId)!.label;
      const firstControl = text(markup.slice(markup.indexOf("mm-factor--main"), markup.indexOf("mm-factor--main") + 400));
      expect(firstControl, lesson.id).toContain(label);
      expect((markup.match(/class="mm-factor[ "]/g) ?? []).length).toBeGreaterThanOrEqual(lesson.factors.length);
    }
    const changed = text(page(attemptAt("experiment", bpmLesson, [trial(bpmLesson, 0)]), bpmLesson, { initialFactors: { bpm: 120, beatsPerBar: 4 } }));
    expect(changed).toContain("Tempo changed from Run A");
    expect(changed).not.toContain("Beats per bar changed");
  });

  it("accepts the default, the suggested value and both ends of every setting", () => {
    for (const lesson of lessons) for (const factor of lesson.factors) {
      if (factor.kind !== "number") continue;
      const values = [factor.defaultValue, factor.min, factor.max, ...(lesson.suggestedChange.factorId === factor.id ? [lesson.suggestedChange.value] : [])];
      for (const value of values) expect(parseFactorNumber(String(value), factor), `${lesson.id} ${factor.id} ${value}`).toBe(value);
    }
  });

  it("sets the recorded run beside the preview, with their difference", () => {
    const markup = text(page(attemptAt("experiment", bpmLesson, [trial(bpmLesson, 0, {}, "Counted aloud")]), bpmLesson, { initialFactors: { bpm: 120, beatsPerBar: 4 } }));
    expect(markup).toContain("Run A Recorded, computed Run B Preview, computed");
    expect(markup).toContain("Tempo 90 BPM 120 BPM +30 BPM");
    expect(markup).toContain("0.667 s 0.500 s −0.167 s");
    expect(markup).toContain("Note on Run A Counted aloud");
    expect(markup).toContain("Record Run B");
    expect(markup).toContain("My locked prediction");
  });

  it("names later runs by their own labels when they are compared", () => {
    const trials = [trial(bpmLesson, 0), trial(bpmLesson, 1, { bpm: 120 }), trial(bpmLesson, 2, { bpm: 150 })];
    const markup = text(page(attemptAt("compare", bpmLesson, trials)));
    expect(markup).toContain("Run B Recorded, computed Run 3 Recorded, computed");
    expect(markup).not.toContain("Run A");
    expect(markup).toContain("Tempo 120 → to 150 BPM +30 BPM Held constant: Beats per bar.");
  });

  it("offers the comparison only for one changed setting, with the reason beside the button", () => {
    const button = /<button aria-describedby="mm-comparison-reason"[^>]*>/;
    const same = page(attemptAt("experiment", bpmLesson, [trial(bpmLesson, 0), trial(bpmLesson, 1)]));
    expect(button.exec(same)?.[0]).toContain("disabled");
    expect(text(same)).toContain("Change one setting before recording the next run.");
    const ready = page(attemptAt("experiment", bpmLesson, twoRuns(bpmLesson)));
    expect(button.exec(ready)?.[0]).not.toContain("disabled");
  });

  it("does not record a run when Enter is pressed in a field: the first submit button is disabled", () => {
    const markup = page(attemptAt("experiment"));
    const form = markup.slice(markup.indexOf("<form"));
    expect(/<button[^>]*type="submit"[^>]*>/.exec(form)?.[0]).toMatch(/disabled=""/);
    expect(form).toContain("Record Run A");
  });

  it("goes back to the experiment from Compare and Explain, not later", () => {
    const has = (stage: LessonStage) => text(page(attemptAt(stage, bpmLesson, twoRuns(bpmLesson)))).includes("Record another run");
    expect(lessonStages.filter(has)).toEqual(["compare", "explain"]);
  });

  it("asks for a different task at Perform than at Transfer", () => {
    for (const lesson of lessons) {
      const perform = text(page(attemptAt("perform", lesson, twoRuns(lesson)), lesson));
      expect(perform, lesson.id).toContain(lesson.performPrompt);
      expect(perform).not.toContain(lesson.transferPrompt);
    }
  });

  it("brings back an unfinished answer, and a stored one when there is no draft", () => {
    const drafts = createDrafts(undefined, "portfolio");
    const attempt = attemptAt("explain", bpmLesson, twoRuns(bpmLesson));
    expect(page(attempt, bpmLesson, { drafts })).toContain(">My explanation text</textarea>");
    drafts.write("phase-proportion:from-bpm-to-period", "explanation", "A newer draft");
    expect(page(attempt, bpmLesson, { drafts })).toContain(">A newer draft</textarea>");
  });

  it("collects the answers in the debrief", () => {
    const markup = text(page(attemptAt("debrief", bpmLesson, twoRuns(bpmLesson))));
    for (const answer of ["My locked prediction", "My explanation text", "My reflection text", "My transfer text", "Test action"]) expect(markup).toContain(answer);
  });

  it("still shows the numbers of a run whose settings can no longer be drawn", () => {
    const old = { ...trial(bpmLesson, 0), factors: { bpm: 0, beatsPerBar: 4 } };
    const markup = page(attemptAt("compare", bpmLesson, [old, trial(bpmLesson, 1, { bpm: 120 })]));
    expect(text(markup)).toContain("0.667");
    expect(markup).toContain("Run B: ");
  });

  it("has a place for messages before there is one", () => {
    for (const stage of ["experiment", "explain", "perform", "transfer"] as const) {
      expect(page(attemptAt(stage, bpmLesson, twoRuns(bpmLesson)))).toContain('<div class="mm-stage-message" role="status"></div>');
    }
  });
});
