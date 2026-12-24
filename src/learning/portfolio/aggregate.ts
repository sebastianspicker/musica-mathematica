import {
  seedForTrial,
  type CurriculumDomainId,
  type CurriculumLessonReader,
  type EvaluationOutput,
  type FactorValue,
  type LessonDefinition,
} from "../../curriculum/contracts";
import { lessonStages, minimumComparisonTrials, type LessonResponseField, type LessonStage } from "../stages";
import {
  attemptKey,
  maximumTrialsPerLesson,
  type LearningPortfolioV2,
  type LessonAttemptV2,
  type TrialSnapshotV2,
} from "./schema";
import {
  isTrialSnapshotV2,
  normalizeLessonAttempt,
  sameJson,
  sanitizePortfolio,
  sanitizeTrial,
} from "./validate";

const responseFields = ["explanation", "performanceReflection", "transferResponse"] as const satisfies readonly LessonResponseField[];

export function createPortfolio(curriculum: CurriculumLessonReader): LearningPortfolioV2 {
  return {
    version: 2,
    active: {
      labId: curriculum.defaultLesson.domainId,
      lessonId: curriculum.defaultLesson.id,
    },
    attempts: {},
  };
}

export function createAttemptV2(
  curriculum: CurriculumLessonReader,
  labId: CurriculumDomainId,
  lessonId: string,
  now = new Date().toISOString(),
): LessonAttemptV2 {
  if (!curriculum.lessonById(labId, lessonId)) {
    throw new RangeError("Attempt must reference a catalog lesson.");
  }
  return { version: 2, labId, lessonId, stage: "orient", trials: [], updatedAt: now };
}

export function activeAttempt(curriculum: CurriculumLessonReader, portfolio: LearningPortfolioV2): LessonAttemptV2 {
  const key = attemptKey(portfolio.active.labId, portfolio.active.lessonId);
  return portfolio.attempts[key]
    ?? createAttemptV2(curriculum, portfolio.active.labId, portfolio.active.lessonId);
}

/** Opens a lesson; an attempt is stored only once the learner does something in it. */
export function selectLesson(
  curriculum: CurriculumLessonReader,
  portfolio: LearningPortfolioV2,
  labId: CurriculumDomainId,
  lessonId: string,
): LearningPortfolioV2 {
  const { active } = portfolio;
  if (!curriculum.lessonById(labId, lessonId) || active.labId === labId && active.lessonId === lessonId) return portfolio;
  return { ...portfolio, active: { labId, lessonId } };
}

/** Joins two versions that both started from `base`: a lesson changed in `mine` stays, any other is as stored, also when it is gone.
 *  Where both changed it and the stored one goes on from mine, the stored one holds everything. */
export function mergeByLesson(
  base: LearningPortfolioV2,
  mine: LearningPortfolioV2,
  stored: LearningPortfolioV2,
): LearningPortfolioV2 {
  const keys = new Set([...Object.keys(stored.attempts), ...Object.keys(mine.attempts)]);
  return {
    ...mine,
    attempts: Object.fromEntries([...keys].flatMap((key) => {
      const [before, here, there] = [base.attempts[key], mine.attempts[key], stored.attempts[key]];
      const attempt = sameJson(here, before) || here && there && !sameJson(there, before) && continuesAttempt(there, here) ? there : here;
      return attempt ? [[key, attempt]] : [];
    })),
  };
}

/** Lessons for which `mergeByLesson` drops stored work, because both versions changed them in different ways. */
export function conflictingLessons(
  base: LearningPortfolioV2,
  mine: LearningPortfolioV2,
  stored: LearningPortfolioV2,
): readonly string[] {
  return Object.entries(stored.attempts).flatMap(([key, there]) => {
    const [before, here] = [base.attempts[key], mine.attempts[key]];
    const bothChanged = hasWork(there) && !sameJson(there, before) && !sameJson(here, before);
    return bothChanged && !(here && (continuesAttempt(there, here) || continuesAttempt(here, there))) ? [key] : [];
  });
}

export function updateAttempt(
  curriculum: CurriculumLessonReader,
  portfolio: LearningPortfolioV2,
  attempt: LessonAttemptV2,
): LearningPortfolioV2 {
  const normalizedAttempt = normalizeLessonAttempt(attempt, curriculum);
  if (!normalizedAttempt) return portfolio;
  return sanitizePortfolio({
    ...portfolio,
    active: { labId: normalizedAttempt.labId, lessonId: normalizedAttempt.lessonId },
    attempts: {
      ...portfolio.attempts,
      [attemptKey(normalizedAttempt.labId, normalizedAttempt.lessonId)]: normalizedAttempt,
    },
  }, curriculum);
}

export function setAttemptPrediction(
  attempt: LessonAttemptV2,
  prediction: string,
  now = new Date().toISOString(),
): LessonAttemptV2 {
  const value = prediction.trim();
  if (!value || stageIndex(attempt.stage) >= stageIndex("experiment")) return attempt;
  return { ...attempt, prediction: value, stage: "predict", updatedAt: now };
}

export function advanceAttempt(
  attempt: LessonAttemptV2,
  stage: LessonStage,
  now = new Date().toISOString(),
): LessonAttemptV2 {
  if (!isNextStage(attempt.stage, stage) || !meetsStageRequirement(attempt, stage)) {
    return attempt;
  }
  return { ...attempt, stage, updatedAt: now };
}

/** Back to the experiment for another run; the prediction stays locked, and runs and answers stay. */
export function reopenExperiment(attempt: LessonAttemptV2, now = new Date().toISOString()): LessonAttemptV2 {
  return attempt.stage === "compare" || attempt.stage === "explain"
    ? { ...attempt, stage: "experiment", updatedAt: now }
    : attempt;
}

/** Takes back the run just recorded, while the experiment is still open. */
export function removeLatestTrial(attempt: LessonAttemptV2, now = new Date().toISOString()): LessonAttemptV2 {
  return attempt.stage === "experiment" && attempt.trials.length > 0
    ? { ...attempt, trials: attempt.trials.slice(0, -1), updatedAt: now }
    : attempt;
}

export function setAttemptResponse(
  attempt: LessonAttemptV2,
  field: LessonResponseField,
  response: string,
  now = new Date().toISOString(),
): LessonAttemptV2 {
  const value = response.trim();
  if (!value || attempt.stage !== responseStage(field)) return attempt;
  return { ...attempt, [field]: value, updatedAt: now };
}

export function recordTrial(
  curriculum: CurriculumLessonReader,
  attempt: LessonAttemptV2,
  trial: TrialSnapshotV2,
  now = new Date().toISOString(),
): LessonAttemptV2 {
  if (attempt.stage !== "experiment" || !attempt.prediction) return attempt;

  const normalizedTrial = sanitizeTrial(trial, curriculum);
  if (!isTrialForAttempt(normalizedTrial, attempt, curriculum)) return attempt;
  return {
    ...attempt,
    trials: [...attempt.trials, normalizedTrial].slice(-maximumTrialsPerLesson),
    updatedAt: now,
  };
}

/** Detect reductions made when accepting a run, before persistence sees it. A thinned trace is not one: no screen shows it. */
export function recordedRunWasTrimmed(previous: LessonAttemptV2, submitted: TrialSnapshotV2, next: LessonAttemptV2): boolean {
  const saved = next.trials.at(-1);
  return saved !== undefined && (
    next.trials.length < previous.trials.length + 1
    || (saved.note?.length ?? 0) < (submitted.note?.length ?? 0)
    || saved.observables.length < submitted.observables.length
  );
}

/** Count of earlier runs, or the highest label in use, so no run still present shares its label with the next one. */
export function nextRunIndex(trials: readonly TrialSnapshotV2[]): number {
  return Math.max(trials.length, ...trials.map(({ id }) => {
    if (id === "Run A") return 1;
    if (id === "Run B") return 2;
    return Number(/^Run (\d{1,9})$/.exec(id)?.[1] ?? 0);
  }));
}

export function runLabel(runCount: number): string {
  if (runCount === 0) return "Run A";
  if (runCount === 1) return "Run B";
  return `Run ${runCount + 1}`;
}

export type TrialSnapshotInput = Readonly<{
  lesson: LessonDefinition;
  runIndex: number;
  factors: Readonly<Record<string, FactorValue>>;
  evaluation: EvaluationOutput;
  note: string;
  recordedAt: string;
}>;

/** Build the persisted snapshot of one evaluated run; `runIndex` comes from `nextRunIndex`. */
export function createTrialSnapshot({ lesson, runIndex, factors, evaluation, note, recordedAt }: TrialSnapshotInput): TrialSnapshotV2 {
  const deterministic = (evaluation.provenance.source === "model" || evaluation.provenance.source === "synthetic") && lesson.protocol.deterministic;
  return { id: runLabel(runIndex), labId: lesson.domainId, lessonId: lesson.id, protocolId: lesson.protocol.id, deterministic, ...(deterministic && lesson.protocol.seed ? { seed: seedForTrial(lesson, factors) } : {}), recordedAt, factors: { ...factors }, observables: evaluation.observables.map((item) => ({ ...item })), trace: evaluation.trace.map((point) => ({ ...point })), provenance: { ...evaluation.provenance }, ...(note.trim() ? { note: note.trim() } : {}) };
}

/** Whether a learner has done anything in this attempt; opening a lesson is not work. */
export function hasWork(attempt: LessonAttemptV2): boolean {
  return attempt.stage !== "orient" || attempt.trials.length > 0
    || attempt.prediction !== undefined || responseFields.some((field) => attempt[field] !== undefined);
}

/** Whether replacing `earlier` with `later` loses nothing: same prediction, runs and answers, then more of them. */
export function continuesAttempt(later: LessonAttemptV2, earlier: LessonAttemptV2): boolean {
  // Runs belong to the prediction made before them, so a prediction may only be new where no run exists yet.
  const samePrediction = earlier.prediction === undefined
    ? earlier.trials.length === 0
    : later.prediction === earlier.prediction;
  return samePrediction
    && stageIndex(later.stage) >= stageIndex(earlier.stage)
    && responseFields.every((field) => earlier[field] === undefined || later[field] === earlier[field])
    && sameJson(later.trials.slice(0, earlier.trials.length), earlier.trials);
}

function isTrialForAttempt(trial: TrialSnapshotV2, attempt: LessonAttemptV2, curriculum: CurriculumLessonReader): boolean {
  return trial.labId === attempt.labId
    && trial.lessonId === attempt.lessonId
    && isTrialSnapshotV2(trial, curriculum);
}

function isNextStage(currentStage: LessonStage, nextStage: LessonStage): boolean {
  return lessonStages[stageIndex(currentStage) + 1] === nextStage;
}

function meetsStageRequirement(attempt: LessonAttemptV2, stage: LessonStage): boolean {
  switch (stage) {
    case "experiment": return Boolean(attempt.prediction);
    case "compare":
    case "explain": return attempt.trials.length >= minimumComparisonTrials;
    case "perform": return Boolean(attempt.explanation);
    case "transfer": return Boolean(attempt.performanceReflection);
    case "debrief": return Boolean(attempt.transferResponse);
    default: return true;
  }
}

function responseStage(field: LessonResponseField): LessonStage {
  switch (field) {
    case "explanation": return "explain";
    case "performanceReflection": return "perform";
    case "transferResponse": return "transfer";
  }
}

function stageIndex(stage: LessonStage): number {
  return lessonStages.indexOf(stage);
}
