import { describe, expect, it } from "vitest";
import type {
  CurriculumLessonReader,
  LessonDefinition,
} from "../../curriculum/contracts";
import { lessonStages } from "../stages";
import { preparePortfolio } from "./compact";
import {
  attemptKey,
  maximumPortfolioJsonBytes,
  type LearningPortfolioV2,
  type LessonAttemptV2,
  type TrialSnapshotV2,
} from "./schema";

describe("portfolio byte compaction", () => {
  it("does not throw when a response is cut at whitespace", () => {
    const curriculum = curriculumWithLessons(1);
    const attempt = attemptFor("lesson-0", "predict", 0, false, 0);
    const portfolio: LearningPortfolioV2 = {
      version: 2,
      active: { labId: "phase-proportion", lessonId: "lesson-0" },
      attempts: {
        [attemptKey("phase-proportion", "lesson-0")]: {
          ...attempt,
          prediction: `${"a".repeat(16_383)} b`,
        },
      },
    };

    const prepared = preparePortfolio(portfolio, curriculum);

    expect(prepared.portfolio?.attempts["phase-proportion:lesson-0"]?.prediction)
      .toBe("a".repeat(16_383));
  });

  it("thins traces only as far as the limit needs", () => {
    const curriculum = curriculumWithLessons(8);
    const pointsLeft = (lessons: number) => {
      const attempts = Object.fromEntries(Array.from({ length: lessons }, (_, index) => [
        attemptKey("phase-proportion", `lesson-${index}`),
        attemptFor(`lesson-${index}`, "experiment", 12, true, index),
      ]));
      const prepared = preparePortfolio({ version: 2, active: { labId: "phase-proportion", lessonId: "lesson-0" }, attempts }, curriculum);
      expect(prepared.byteLength).toBeLessThanOrEqual(maximumPortfolioJsonBytes);
      const trials = Object.values(prepared.portfolio?.attempts ?? {}).flatMap((attempt) => attempt.trials);
      expect(trials).toHaveLength(lessons * 12);
      return [prepared.normalizationStatus, new Set(trials.map((trial) => trial.trace.length))];
    };

    expect(pointsLeft(2)).toEqual(["unchanged", new Set([256])]);
    expect(pointsLeft(3)).toEqual(["compacted", new Set([128])]);
    expect(pointsLeft(4)).toEqual(["compacted", new Set([64])]);
  }, 30_000);

  it("removes neither runs nor lessons when traces are not enough", () => {
    const curriculum = curriculumWithLessons(72);
    const attempts = Object.fromEntries(Array.from({ length: 72 }, (_, index) => [
      attemptKey("phase-proportion", `lesson-${index}`),
      attemptFor(`lesson-${index}`, "debrief", 2, false, index),
    ]));
    const portfolio: LearningPortfolioV2 = { version: 2, active: { labId: "phase-proportion", lessonId: "lesson-0" }, attempts };

    const prepared = preparePortfolio(portfolio, curriculum);

    expect(prepared.normalizationStatus).toBe("blocked");
    expect(prepared.portfolio).toEqual(portfolio);
    expect(prepared.json).toBeUndefined();
  }, 30_000);
});

describe("hostile stored data", () => {
  const curriculum = curriculumWithLessons(3);
  const text = JSON.stringify({
    version: 2,
    active: { labId: "phase-proportion", lessonId: "lesson-0" },
    attempts: Object.fromEntries(["experiment", "debrief", "predict"].map((stage, index) => [
      `phase-proportion:lesson-${index}`,
      { ...attemptFor(`lesson-${index}`, stage as LessonAttemptV2["stage"], stage === "predict" ? 0 : 3, false, index), prediction: "short" },
    ])),
  });

  it("neither pollutes prototypes nor fails on deep nesting or doubled lessons", () => {
    const nested = `${"[".repeat(100_000)}${"]".repeat(100_000)}`;
    const hostile = text
      .replace('"factors":{', '"factors":{"__proto__":{"polluted":true},"constructor":1,')
      .replace('"attempts":{', `"attempts":{"__proto__":{"polluted":true},"constructor":{},"deep":${nested},"again":${JSON.stringify(attemptFor("lesson-0", "predict", 0, false, 0))},`);
    const prepared = preparePortfolio(JSON.parse(hostile), curriculum);
    expect(Object.keys(prepared.portfolio?.attempts ?? {}).sort()).toEqual(["phase-proportion:lesson-0", "phase-proportion:lesson-1", "phase-proportion:lesson-2"]);
    expect(prepared.portfolio?.attempts["phase-proportion:lesson-0"]?.trials).toHaveLength(3);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });

  it("gives a stable result for 300 damaged copies", () => {
    let seed = 20_261_224;
    const random = (limit: number): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed % limit;
    };
    const junk = [null, -1, 1e308, "", " \u{1F3BC} ", [], {}, true, "x".repeat(20_000), "2026", "compare"];
    const damage = (value: unknown): unknown => {
      if (typeof value !== "object" || value === null || random(12) === 0) return junk[random(junk.length)];
      const copy = (Array.isArray(value) ? [...value] : { ...value }) as Record<string, unknown>;
      const keys = Object.keys(copy);
      const key = keys[random(Math.max(keys.length, 1))];
      if (key === undefined) return copy;
      if (random(5) === 0) delete copy[key];
      else copy[key] = damage(copy[key]);
      return copy;
    };
    let opened = 0;
    for (let round = 0; round < 300; round += 1) {
      const parsed = JSON.parse(text) as { attempts: unknown };
      const first = preparePortfolio(JSON.parse(JSON.stringify({ ...parsed, attempts: damage(parsed.attempts) })), curriculum);
      if (first.json === undefined) continue;
      opened += 1;
      const second = preparePortfolio(JSON.parse(first.json), curriculum);
      expect(second).toMatchObject({ json: first.json, normalizationStatus: "unchanged" });
    }
    expect(opened).toBeGreaterThan(150);
  }, 30_000);
});

function curriculumWithLessons(count: number): CurriculumLessonReader {
  const lessons = Array.from({ length: count }, (_, index) => lesson(`lesson-${index}`));
  return {
    defaultLesson: lessons[0]!,
    lessonById: (domainId, lessonId) => domainId === "phase-proportion"
      ? lessons.find((candidate) => candidate.id === lessonId)
      : undefined,
  };
}

function lesson(id: string): LessonDefinition {
  return {
    id,
    domainId: "phase-proportion",
    number: 1,
    level: "foundation",
    title: id,
    shortTitle: id,
    question: "Question",
    objective: "Objective",
    equation: "x = 1",
    equationCaption: "Caption",
    predictionPrompt: "Predict",
    experimentPrompt: "Experiment",
    interpretationPrompt: "Interpret",
    transferPrompt: "Transfer", performPrompt: "Play.", suggestedChange: { factorId: "factor", value: 1 }, keyObservableIds: [],
    factors: [{
      id: "factor",
      kind: "number",
      label: "Factor",
      min: 0,
      max: 2,
      step: 1,
      defaultValue: 1,
      help: "Factor",
    }],
    claimIds: ["model.deterministic"],
    sourceIds: [],
    protocol: { id: `phase-proportion.${id}.v1`, deterministic: true, durationSeconds: 1 },
    inputModes: ["synthetic"],
  };
}

function attemptFor(
  lessonId: string,
  stage: LessonAttemptV2["stage"],
  trialCount: number,
  largeTrials: boolean,
  offset: number,
): LessonAttemptV2 {
  const response = "r".repeat(16_384);
  return {
    version: 2,
    labId: "phase-proportion",
    lessonId,
    stage,
    prediction: response,
    ...(lessonStages.indexOf(stage) >= lessonStages.indexOf("perform")
      ? { explanation: response }
      : {}),
    ...(lessonStages.indexOf(stage) >= lessonStages.indexOf("transfer")
      ? { performanceReflection: response }
      : {}),
    ...(stage === "debrief" ? { transferResponse: response } : {}),
    trials: Array.from({ length: trialCount }, (_, index) =>
      trialFor(lessonId, index, largeTrials)),
    updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, offset)).toISOString(),
  };
}

function trialFor(lessonId: string, index: number, large: boolean): TrialSnapshotV2 {
  const repeat = (value: string, count: number): string => large ? value.repeat(count) : value;
  return {
    id: `Run ${index}`,
    labId: "phase-proportion",
    lessonId,
    protocolId: `phase-proportion.${lessonId}.v1`,
    deterministic: true,
    recordedAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    factors: { factor: 1 },
    observables: Array.from({ length: large ? 24 : 1 }, (_, observableIndex) => ({
      id: `observable-${observableIndex}`,
      label: repeat("l", 256),
      value: repeat("v", 1_024),
      unit: repeat("u", 256),
      aggregation: "instantaneous" as const,
      claimId: "model.deterministic",
    })),
    trace: Array.from({ length: large ? 256 : 0 }, (_, pointIndex) => ({
      x: pointIndex,
      y: pointIndex,
      series: repeat("s", 256),
    })),
    provenance: {
      source: "model",
      calibration: "uncalibrated",
      method: repeat("m", 1_024),
    },
    note: repeat("n", 16_384),
  };
}
