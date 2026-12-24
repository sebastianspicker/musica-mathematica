import { describe, expect, it } from "vitest";
import { lessonStages, type LessonStage } from "../stages";
import {
  type LearningPortfolioV2,
  type LessonAttemptV2,
  type TrialSnapshotV2,
  maximumResponseCodePoints,
  maximumTracePointsPerTrial,
  maximumTrialsPerLesson,
} from "./schema";
import {
  activeAttempt,
  advanceAttempt,
  continuesAttempt,
  createAttemptV2,
  createPortfolio,
  createTrialSnapshot,
  hasWork,
  mergeByLesson,
  conflictingLessons,
  nextRunIndex,
  recordTrial,
  recordedRunWasTrimmed,
  removeLatestTrial,
  reopenExperiment,
  runLabel,
  selectLesson,
  setAttemptPrediction,
  setAttemptResponse,
  updateAttempt,
} from "./aggregate";
import type { EvaluationOutput } from "../../curriculum/contracts";
import { testCurriculum } from "./curriculumFixture.test-helper";

describe("portfolio aggregate", () => {
  it("retains the complete inquiry gate chain", () => {
    const orient = createAttemptV2(testCurriculum, "phase-proportion", "from-bpm-to-period", "2026-08-28T10:00:00.000Z");
    expect(advanceAttempt(orient, "predict", "2026-08-28T10:01:00.000Z").stage).toBe("predict");
    expect(advanceAttempt(orient, "experiment", "2026-08-28T10:01:00.000Z")).toBe(orient);

    const predicted = setAttemptPrediction(orient, "The period halves.", "2026-08-28T10:01:00.000Z");
    const experiment = advanceAttempt(predicted, "experiment", "2026-08-28T10:02:00.000Z");
    const oneTrial = recordTrial(testCurriculum, experiment, trial("Run A"), "2026-08-28T10:03:00.000Z");
    expect(advanceAttempt(oneTrial, "compare", "2026-08-28T10:04:00.000Z")).toBe(oneTrial);

    const twoTrials = recordTrial(testCurriculum, oneTrial, trial("Run B"), "2026-08-28T10:04:00.000Z");
    const compare = advanceAttempt(twoTrials, "compare", "2026-08-28T10:05:00.000Z");
    const explain = advanceAttempt(compare, "explain", "2026-08-28T10:06:00.000Z");
    expect(advanceAttempt(explain, "perform", "2026-08-28T10:07:00.000Z")).toBe(explain);

    const explained = setAttemptResponse(explain, "explanation", "Tempo and period are inverse.", "2026-08-28T10:07:00.000Z");
    const perform = advanceAttempt(explained, "perform", "2026-08-28T10:08:00.000Z");
    const reflected = setAttemptResponse(perform, "performanceReflection", "I kept the pulse steady.", "2026-08-28T10:09:00.000Z");
    const transfer = advanceAttempt(reflected, "transfer", "2026-08-28T10:10:00.000Z");
    const transferred = setAttemptResponse(transfer, "transferResponse", "I can set a pulse from tempo.", "2026-08-28T10:11:00.000Z");

    expect(advanceAttempt(transferred, "debrief", "2026-08-28T10:12:00.000Z").stage).toBe("debrief");
  });

  it("caps a stored trace while retaining both endpoints", () => {
    const experiment = advanceAttempt(
      setAttemptPrediction(createAttemptV2(testCurriculum, "phase-proportion", "from-bpm-to-period"), "The period halves."),
      "experiment",
    );
    const trace = Array.from({ length: 1000 }, (_, x) => ({ x, y: x / 1000, series: "period" }));
    const recorded = recordTrial(testCurriculum, experiment, trial("Run A", trace));

    expect(recorded.trials[0]?.trace).toHaveLength(maximumTracePointsPerTrial);
    expect(recorded.trials[0]?.trace.at(0)?.x).toBe(0);
    expect(recorded.trials[0]?.trace.at(-1)?.x).toBe(999);
  });

  it("uses the supplied reader for the initial active lesson", () => {
    const rhythmLesson = testCurriculum.lessonById("rhythm-meter", "cycles-and-euclidean-rhythm");
    if (!rhythmLesson) throw new Error("Missing synthetic rhythm lesson.");

    const curriculum = { ...testCurriculum, defaultLesson: rhythmLesson };

    expect(createPortfolio(curriculum).active).toEqual({ labId: "rhythm-meter", lessonId: "cycles-and-euclidean-rhythm" });
  });

  it("advances an immutably updated prediction regardless of property insertion order", () => {
    const attempt = createAttemptV2(
      testCurriculum,
      "phase-proportion",
      "from-bpm-to-period",
      "2026-08-28T10:00:00.000Z",
    );
    const predicted = setAttemptPrediction(
      attempt,
      "The period halves.",
      "2026-08-28T10:01:00.000Z",
    );

    expect(advanceAttempt(predicted, "experiment", "2026-08-28T10:02:00.000Z").stage)
      .toBe("experiment");
  });

  it("normalizes oversized new responses while preserving inquiry progression", () => {
    const oversized = "🎼".repeat(maximumResponseCodePoints + 1);
    const orient = createAttemptV2(
      testCurriculum,
      "phase-proportion",
      "from-bpm-to-period",
      "2026-08-28T10:00:00.000Z",
    );
    const predicted = setAttemptPrediction(orient, oversized);
    const experiment = advanceAttempt(predicted, "experiment");
    const oneTrial = recordTrial(testCurriculum, experiment, trial("Run A"));
    const twoTrials = recordTrial(testCurriculum, oneTrial, trial("Run B"));
    const compare = advanceAttempt(twoTrials, "compare");
    const explain = advanceAttempt(compare, "explain");
    const explained = setAttemptResponse(explain, "explanation", oversized);
    const updated = updateAttempt(testCurriculum, createPortfolio(testCurriculum), explained);
    const stored = activeAttempt(testCurriculum, updated);

    expect(Array.from(stored.prediction ?? "")).toHaveLength(maximumResponseCodePoints);
    expect(Array.from(stored.explanation ?? "")).toHaveLength(maximumResponseCodePoints);
    expect(advanceAttempt(stored, "perform").stage).toBe("perform");
  });
});

describe("order of recorded runs", () => {
  const at = (id: string, bpm: number, recordedAt: string): TrialSnapshotV2 => ({ ...trial(id), recordedAt, factors: { bpm, beatsPerBar: 4 } });
  const start = {
    ...createAttemptV2(testCurriculum, "phase-proportion", "from-bpm-to-period", "2026-08-28T10:00:00.000Z"),
    stage: "experiment" as const,
    prediction: "The period halves.",
  };
  const store = (attempt: LessonAttemptV2) => activeAttempt(testCurriculum, updateAttempt(testCurriculum, createPortfolio(testCurriculum), attempt));

  it("keeps recording order after the computer clock was set back", () => {
    let attempt = store(recordTrial(testCurriculum, start, at("Run A", 90, "2026-08-28T12:00:00.000Z")));
    attempt = store(recordTrial(testCurriculum, attempt, at("Run B", 120, "2026-08-28T11:00:00.000Z")));
    attempt = store(recordTrial(testCurriculum, attempt, at("Run 3", 150, "2026-08-28T11:01:00.000Z")));
    expect(attempt.trials.map((item) => item.factors.bpm)).toEqual([90, 120, 150]);
  });

  it("keeps new runs at the limit although the earlier ones carry later times", () => {
    let attempt = store({ ...start, trials: Array.from({ length: 12 }, (_, index) => at(runLabel(index), 60 + index, "2099-01-01T00:00:00.000Z")) });
    for (const bpm of [201, 202, 203]) {
      attempt = store(recordTrial(testCurriculum, attempt, at(runLabel(nextRunIndex(attempt.trials)), bpm, "2026-08-28T11:00:00.000Z")));
      expect(attempt.trials.at(-1)?.factors.bpm).toBe(bpm);
    }
    expect(attempt.trials.slice(-3).map((item) => item.id)).toEqual(["Run 13", "Run 14", "Run 15"]);
  });
});

describe("inquiry stages", () => {
  const now = "2026-08-28T12:00:00.000Z";
  const at = (stage: LessonStage): LessonAttemptV2 => ({
    ...createAttemptV2(testCurriculum, "phase-proportion", "from-bpm-to-period", "2026-08-28T10:00:00.000Z"),
    stage, prediction: "The period halves.", explanation: "Kept explanation.", trials: [trial("Run A"), trial("Run B")],
  });

  it.each(["experiment", "compare", "explain", "perform", "transfer", "debrief"] as const)("locks the prediction from %s on", (stage) => {
    expect(setAttemptPrediction(at(stage), "Another idea.", now)).toEqual(at(stage));
  });

  it.each([
    ["explanation", "explain"], ["performanceReflection", "perform"], ["transferResponse", "transfer"],
  ] as const)("accepts %s only at %s", (field, own) => {
    for (const stage of lessonStages) {
      expect(setAttemptResponse(at(stage), field, "New text.", now)[field] === "New text.").toBe(stage === own);
    }
  });

  it("accepts a run only in the experiment", () => {
    for (const stage of lessonStages) {
      expect(recordTrial(testCurriculum, at(stage), trial("Run 3"), now).trials.length === 3).toBe(stage === "experiment");
    }
  });

  it("refuses transfer and debrief without the text before them", () => {
    expect(advanceAttempt(at("perform"), "transfer", now).stage).toBe("perform");
    expect(advanceAttempt(at("transfer"), "debrief", now).stage).toBe("transfer");
  });

  it.each(["compare", "explain"] as const)("returns from %s to record another run, with prediction, runs and answers", (stage) => {
    const reopened = reopenExperiment(at(stage), now);
    expect(reopened).toEqual({ ...at(stage), stage: "experiment", updatedAt: now });
    const compared = advanceAttempt(recordTrial(testCurriculum, reopened, trial("Run 3"), now), "compare", now);
    expect(compared).toMatchObject({ stage: "compare", prediction: "The period halves.", explanation: "Kept explanation." });
    expect(compared.trials.map((run) => run.id)).toEqual(["Run A", "Run B", "Run 3"]);
  });

  it("does not return to the experiment from any other stage", () => {
    for (const stage of lessonStages.filter((candidate) => candidate !== "compare" && candidate !== "explain")) {
      expect(reopenExperiment(at(stage), now)).toEqual(at(stage));
    }
  });

  it("removes the latest run only in the experiment", () => {
    for (const stage of lessonStages) {
      expect(removeLatestTrial(at(stage), now).trials.map((run) => run.id)).toEqual(stage === "experiment" ? ["Run A"] : ["Run A", "Run B"]);
    }
    const none = { ...at("experiment"), trials: [] };
    expect(removeLatestTrial(none, now)).toBe(none);
  });

  it("never gives a new run the label of a run that is still there", () => {
    const next = (...ids: string[]) => runLabel(nextRunIndex(ids.map((id) => trial(id))));
    expect(next("Run A")).toBe("Run B");
    expect(next("Run B")).toBe("Run 3");
    expect(next("Run 7", "Run A")).toBe("Run 8");
    expect(next("Run 13", "First try")).toBe("Run 14");
    const full = { ...at("experiment"), trials: Array.from({ length: 12 }, (_, index) => trial(runLabel(index + 2))) };
    const removed = removeLatestTrial(full, now);
    expect(removed.trials.map((run) => run.id)).not.toContain(runLabel(nextRunIndex(removed.trials)));
  });
});

describe("lessons without work", () => {
  const visited = createAttemptV2(testCurriculum, "phase-proportion", "from-bpm-to-period", "2026-08-28T10:00:00.000Z");

  it("are not stored by opening them", () => {
    const portfolio = createPortfolio(testCurriculum);
    const selected = selectLesson(testCurriculum, portfolio, "ensemble-dynamics", "lock-in-and-order");
    expect(selected).toEqual({ ...portfolio, active: { labId: "ensemble-dynamics", lessonId: "lock-in-and-order" } });
    expect(activeAttempt(testCurriculum, selected)).toMatchObject({ lessonId: "lock-in-and-order", stage: "orient", trials: [] });
    expect(selectLesson(testCurriculum, selected, "ensemble-dynamics", "lock-in-and-order")).toBe(selected);
    expect(selectLesson(testCurriculum, selected, "ensemble-dynamics", "added-later")).toBe(selected);
  });

  it.each([
    [{}, false], [{ stage: "predict" }, true], [{ prediction: "x" }, true], [{ explanation: "x" }, true], [{ trials: [trial("Run A")] }, true],
  ] as const)("are told apart: %o", (change, expected) => {
    expect(hasWork({ ...visited, ...change })).toBe(expected);
  });
});

describe("mergeByLesson", () => {
  const [a, b, c] = ["from-bpm-to-period", "second", "third"].map((lessonId): LessonAttemptV2 => ({ version: 2, labId: "phase-proportion", lessonId, stage: "predict", trials: [], updatedAt: "2026-08-28T10:00:00.000Z" })) as [LessonAttemptV2, LessonAttemptV2, LessonAttemptV2];
  const of = (...attempts: LessonAttemptV2[]): LearningPortfolioV2 => ({ ...createPortfolio(testCurriculum), attempts: Object.fromEntries(attempts.map((attempt) => [attempt.lessonId, attempt])) });
  const changed = (attempt: LessonAttemptV2, prediction: string): LessonAttemptV2 => ({ ...attempt, prediction });

  it("keeps lessons changed here and takes every other from storage", () => {
    const mine = changed(a, "mine");
    expect(mergeByLesson(of(a, b), of(mine, b), of(a, changed(b, "theirs"), c))).toEqual(of(mine, changed(b, "theirs"), c));
  });

  it("follows a clear elsewhere, except for work not saved here", () => {
    expect(mergeByLesson(of(a, b), of(a, b), of())).toEqual(of());
    expect(mergeByLesson(of(a, b), of(a, changed(b, "mine")), of())).toEqual(of(changed(b, "mine")));
  });

  it("takes a lesson that goes on from the one here, but not over a step back made here", () => {
    const further = { ...changed(a, "mine"), stage: "experiment" as const };
    expect(mergeByLesson(of(a), of(changed(a, "mine")), of(further))).toEqual(of(further));
    expect(mergeByLesson(of(further), of(changed(a, "mine")), of(further))).toEqual(of(changed(a, "mine")));
  });

  it("names the lessons whose stored version would be lost", () => {
    const [mine, theirs] = [changed(a, "mine"), changed(a, "theirs")];
    expect(conflictingLessons(of(a, b), of(mine, b), of(theirs, changed(b, "theirs")))).toEqual([a.lessonId]);
    expect(conflictingLessons(of(a, b), of(b), of(theirs, b))).toEqual([a.lessonId]);
    expect(conflictingLessons(of(a), of(mine), of(a))).toEqual([]);
    expect(conflictingLessons(of(a), of(mine), of({ ...mine, stage: "experiment" }))).toEqual([]);
    expect(conflictingLessons(of(a), of(mine), of())).toEqual([]);
  });

  it("does not bring back a lesson removed here", () => {
    expect(mergeByLesson(of(a, b), of(b), of(a, b))).toEqual(of(b));
  });
});

describe("continuesAttempt", () => {
  const earlier: LessonAttemptV2 = {
    ...createAttemptV2(testCurriculum, "phase-proportion", "from-bpm-to-period", "2026-08-28T10:00:00.000Z"),
    stage: "explain", prediction: "The period halves.", explanation: "Because.", trials: [trial("Run A"), trial("Run B")],
  };

  it.each<[string, Partial<LessonAttemptV2>, boolean]>([
    ["itself", {}, true],
    ["more runs and answers", { stage: "transfer", performanceReflection: "Steady.", trials: [...earlier.trials, trial("Run 3")] }, true],
    ["another prediction", { prediction: "No change." }, false],
    ["another answer", { explanation: "No idea." }, false],
    ["a missing answer", { explanation: undefined }, false],
    ["an earlier stage", { stage: "compare" }, false],
    ["one run fewer", { trials: [trial("Run A")] }, false],
    ["another first run", { trials: [trial("Run X"), trial("Run B"), trial("Run 3")] }, false],
  ])("judges %s", (_name, change, expected) => {
    expect(continuesAttempt({ ...earlier, ...change }, earlier)).toBe(expected);
  });

  it("accepts a first prediction only while there are no runs", () => {
    const started: LessonAttemptV2 = { ...earlier, stage: "predict", prediction: undefined, explanation: undefined, trials: [] };
    expect(continuesAttempt(earlier, started)).toBe(true);
    expect(continuesAttempt(earlier, { ...started, trials: [trial("Run A")] })).toBe(false);
  });
});

describe("recorded run trimming notice", () => {
  const attempt = {
    ...createAttemptV2(testCurriculum, "phase-proportion", "from-bpm-to-period", "2026-08-28T10:00:00.000Z"),
    stage: "experiment" as const,
    prediction: "The period halves.",
    trials: [trial("Run A"), trial("Run B")],
  };
  const submittedTrial = trial("Run 3");

  it("does not report an unchanged accepted run", () => {
    const next = recordTrial(testCurriculum, attempt, submittedTrial);
    expect(next).not.toBe(attempt);
    expect(recordedRunWasTrimmed(attempt, submittedTrial, next)).toBe(false);
  });

  it("reports a shortened Unicode note", () => {
    const submitted = { ...submittedTrial, note: "🎼".repeat(16_385) };
    const next = recordTrial(testCurriculum, attempt, submitted);
    expect(recordedRunWasTrimmed(attempt, submitted, next)).toBe(true);
  });

  it("reports removal of the oldest run when recording a thirteenth", () => {
    const previous = { ...attempt, trials: Array.from({ length: 12 }, (_, i) => trial(`Run ${i + 1}`)) };
    const submitted = trial("Run 13");
    const next = recordTrial(testCurriculum, previous, submitted);
    expect(next.trials).toHaveLength(12);
    expect(recordedRunWasTrimmed(previous, submitted, next)).toBe(true);
  });

  it("does not report a thinned trace, which no screen shows", () => {
    const submitted = trial("Run 3", Array.from({ length: 300 }, (_, x) => ({ x, y: x, series: "test" })));
    const next = recordTrial(testCurriculum, attempt, submitted);
    expect(next.trials.at(-1)?.trace).toHaveLength(256);
    expect(recordedRunWasTrimmed(attempt, submitted, next)).toBe(false);
  });
});

describe("trial snapshots", () => {
  const lesson = testCurriculum.defaultLesson;
  const evaluation = {
    observables: [{ id: "period", label: "Period", value: 0.5, unit: "s", aggregation: "instantaneous", claimId: "math.identity" }],
    trace: [{ x: 0, y: 1, series: "test" }],
    provenance: { source: "model", calibration: "uncalibrated", method: "test" },
  } as unknown as EvaluationOutput;
  const factors = { bpm: 120, beatsPerBar: 4 };
  const recordedAt = "2026-08-28T10:00:00.000Z";

  it("labels the first runs A and B, then by position", () => {
    expect([0, 1, 2, 5].map(runLabel)).toEqual(["Run A", "Run B", "Run 3", "Run 6"]);
  });

  it("keeps numbering runs after the oldest ones drop out at the trial cap", () => {
    const labelled = (labels: readonly string[]) => labels.map((id) => ({ id })) as unknown as TrialSnapshotV2[];
    expect(nextRunIndex([])).toBe(0);
    expect(nextRunIndex(labelled(["Run A", "Run B"]))).toBe(2);
    const full = Array.from({ length: maximumTrialsPerLesson }, (_, index) => runLabel(index));
    expect(runLabel(nextRunIndex(labelled(full)))).toBe("Run 13");
    expect(runLabel(nextRunIndex(labelled([...full.slice(1), "Run 13"])))).toBe("Run 14");
  });

  it("copies evaluation data and trims the note", () => {
    const snapshot = createTrialSnapshot({ lesson, runIndex: 1, factors, evaluation, note: "  steady  ", recordedAt });
    expect(snapshot).toEqual({
      id: "Run B",
      labId: "phase-proportion",
      lessonId: "from-bpm-to-period",
      protocolId: "phase-proportion.from-bpm-to-period.v1",
      deterministic: true,
      recordedAt,
      factors,
      observables: evaluation.observables,
      trace: evaluation.trace,
      provenance: evaluation.provenance,
      note: "steady",
    });
    expect(snapshot.factors).not.toBe(factors);
    expect(snapshot.observables[0]).not.toBe(evaluation.observables[0]);
  });

  it("omits an empty note and is not deterministic for recorded audio", () => {
    const recorded = { ...evaluation, provenance: { ...evaluation.provenance, source: "file" } } as EvaluationOutput;
    const snapshot = createTrialSnapshot({ lesson, runIndex: 0, factors, evaluation: recorded, note: "  ", recordedAt });
    expect(snapshot.deterministic).toBe(false);
    expect(snapshot).not.toHaveProperty("note");
    expect(snapshot).not.toHaveProperty("seed");
  });

  it("seeds deterministic runs from the protocol seed", () => {
    const seeded = { ...lesson, protocol: { ...lesson.protocol, seed: "factor:bpm" } };
    expect(createTrialSnapshot({ lesson: seeded, runIndex: 0, factors, evaluation, note: "", recordedAt }).seed).toBe("120");
  });
});

function trial(id: string, trace: TrialSnapshotV2["trace"] = []): TrialSnapshotV2 {
  return {
    id,
    labId: "phase-proportion",
    lessonId: "from-bpm-to-period",
    protocolId: "phase-proportion.from-bpm-to-period.v1",
    deterministic: true,
    recordedAt: "2026-08-28T10:00:00.000Z",
    factors: { bpm: 120, beatsPerBar: 4 },
    observables: [{ id: "period", label: "Period", value: 0.5, unit: "s", aggregation: "instantaneous", claimId: "math.identity" }],
    trace,
    provenance: { source: "model", calibration: "uncalibrated", method: "test" },
  };
}
