import { useMemo, useState, type FormEvent } from "react";
import { defaultFactorsFor, type EvaluationOutput, type FactorValue, type InputMode, type LessonDefinition } from "../../curriculum/contracts";
import type { CurriculumRegistry } from "../../curriculum/registry";
import { assessTrialComparison } from "../../learning/inquiry/comparison";
import { factorsForAttempt, recordingBlocker } from "../../learning/inquiry/recording";
import { advanceAttempt, createTrialSnapshot, nextRunIndex, recordedRunWasTrimmed, recordTrial, removeLatestTrial, reopenExperiment, runLabel, setAttemptPrediction, setAttemptResponse } from "../../learning/portfolio/aggregate";
import { attemptKey, type LessonAttemptV2 } from "../../learning/portfolio/schema";
import type { LessonResponseField, LessonStage } from "../../learning/stages";
import type { DraftField, InquiryMessage, LessonWorkbenchRuntimeView, ResponseStage } from "../../ui/workbench/types";
import type { Drafts } from "../portfolio/drafts";
import { changedBetween, shownRuns } from "./lessonRuns";

export type LessonControllerDependencies = Readonly<{
  curriculum: CurriculumRegistry;
  lesson: LessonDefinition;
  attempt: LessonAttemptV2;
  drafts: Drafts;
  initialFactors?: Readonly<Record<string, FactorValue>>;
  onAttemptChange: (attempt: LessonAttemptV2) => void;
  onPersistenceMessage: (message: string | null) => void;
}>;

export type LessonController = LessonWorkbenchRuntimeView & Readonly<{
  /** Result of the current settings; null while a recording has not been analysed yet. */
  evaluation: EvaluationOutput | null;
  setAudioEvaluation: (evaluation: EvaluationOutput | null) => void;
  setAudioBusy: (busy: boolean) => void;
  /** The microphone is open, so the lesson must stay silent. */
  capturing: boolean;
}>;

export function useLessonController({ curriculum, lesson, attempt, drafts, initialFactors, onAttemptChange, onPersistenceMessage }: LessonControllerDependencies): LessonController {
  const lessonKey = attemptKey(lesson.domainId, lesson.id);
  const [factors, setFactors] = useState<Record<string, FactorValue>>(() => factorsForAttempt(lesson, attempt, initialFactors));
  const [inputMode, setInputMode] = useState<InputMode>("synthetic");
  const [audioEvaluation, setAudioEvaluation] = useState<EvaluationOutput | null>(null);
  const [audioBusy, setAudioBusy] = useState(false);
  const [note, setNoteText] = useState(() => drafts.read(lessonKey, "note"));
  // A message belongs to the stage it was written in.
  const [message, setMessage] = useState<InquiryMessage & Readonly<{ stage: LessonStage }> | null>(null);

  const modelEvaluation = useMemo(() => curriculum.evaluatorFor(lesson.domainId, lesson.id)(factors), [curriculum, factors, lesson]);
  const evaluation = inputMode === "synthetic" ? modelEvaluation : audioEvaluation;
  const comparison = useMemo(() => assessTrialComparison(lesson, attempt.trials), [attempt.trials, lesson]);
  const recordLabel = runLabel(nextRunIndex(attempt.trials));
  const runs = useMemo(
    () => shownRuns(lesson, attempt, { label: recordLabel, factors, inputMode, evaluation }),
    [attempt, evaluation, factors, inputMode, lesson, recordLabel],
  );
  const changedFactorIds = useMemo(() => changedBetween(lesson, runs), [lesson, runs]);
  const lastRun = runs.at(-1);
  const limit = useMemo(() => {
    if (!lastRun) return null;
    if (lastRun.source === "microphone" || lastRun.source === "file") return audioEvaluation?.annotation ?? null;
    return curriculum.evaluatorFor(lesson.domainId, lesson.id)({ ...defaultFactorsFor(lesson), ...lastRun.factors }).annotation;
  }, [audioEvaluation, curriculum, lastRun, lesson]);

  function say(text: string): void {
    setMessage((previous) => ({ text, stage: attempt.stage, count: (previous?.count ?? 0) + 1 }));
  }

  function setNote(text: string): void {
    setNoteText(text);
    drafts.write(lessonKey, "note", text);
  }

  function advance(next: LessonAttemptV2, stage: LessonStage): boolean {
    if (next.stage !== stage) return false;
    setMessage(null);
    onAttemptChange(next);
    return true;
  }

  function submittedText(event: FormEvent<HTMLFormElement>, field: DraftField): string {
    event.preventDefault();
    return String(new FormData(event.currentTarget).get(field) ?? "");
  }

  return {
    runs,
    changedFactorIds,
    comparison,
    limit,
    evaluation,
    factors,
    inputMode,
    readyToRecord: inputMode === "synthetic" || (evaluation !== null && !audioBusy),
    message: message?.stage === attempt.stage ? message : null,
    note,
    recordLabel,
    removableRun: attempt.stage === "experiment" ? attempt.trials.at(-1)?.id ?? null : null,
    draft: (field) => drafts.read(lessonKey, field) || (attempt[field] ?? ""),
    keepDraft: (field, text) => { drafts.write(lessonKey, field, text); },
    beginPrediction: () => { advance(advanceAttempt(attempt, "predict"), "predict"); },
    changeInputMode: (mode) => {
      setInputMode(mode);
      setAudioEvaluation(null);
      setMessage(null);
    },
    openComparison: () => {
      if (comparison.valid) advance(advanceAttempt(attempt, "compare"), "compare");
      else say(comparison.reason);
    },
    openInterpretation: () => { advance(advanceAttempt(attempt, "explain"), "explain"); },
    recordAnotherRun: () => { advance(reopenExperiment(attempt), "experiment"); },
    recordCurrentRun: () => {
      const blocked = recordingBlocker(attempt, inputMode, audioEvaluation, lesson, audioBusy);
      if (blocked || !evaluation) {
        say(blocked ?? "There is no result to record yet.");
        return;
      }
      const trial = createTrialSnapshot({ lesson, runIndex: nextRunIndex(attempt.trials), factors, evaluation, note, recordedAt: new Date().toISOString() });
      const next = recordTrial(curriculum, attempt, trial);
      if (next === attempt) {
        say("This run could not be recorded.");
        return;
      }
      // Saving happens inside onAttemptChange; its own message, such as a full storage, must have the last word.
      if (recordedRunWasTrimmed(attempt, trial, next)) {
        onPersistenceMessage("Something was left out to stay within the limits: the oldest run or the end of a long note.");
      }
      onAttemptChange(next);
      setNote("");
      say(next.trials.length === 1 ? `${trial.id} recorded. Now change one setting.` : `${trial.id} recorded.`);
    },
    removeLatestRun: () => {
      const latest = attempt.trials.at(-1);
      const next = removeLatestTrial(attempt);
      if (!latest || next === attempt) return;
      // With the last run its button goes away.
      if (next.trials.length === 0) document.getElementById("mm-stage-heading")?.focus({ preventScroll: true });
      onAttemptChange(next);
      // Settings and note come back, so nothing written is lost.
      setFactors(factorsForAttempt(lesson, attempt, latest.factors));
      setNote([latest.note, note].filter(Boolean).join("\n"));
      say(`${latest.id} removed. Its settings are still here.`);
    },
    savePrediction: (event) => {
      const next = advanceAttempt(setAttemptPrediction(attempt, submittedText(event, "prediction")), "experiment");
      if (advance(next, "experiment")) drafts.write(lessonKey, "prediction", "");
      else say("Write your prediction first.");
    },
    saveResponse: (event, field: LessonResponseField, nextStage: ResponseStage) => {
      const next = advanceAttempt(setAttemptResponse(attempt, field, submittedText(event, field)), nextStage);
      if (advance(next, nextStage)) drafts.write(lessonKey, field, "");
      else say("Write your answer first.");
    },
    setNote,
    updateFactor: (factorId, value) => {
      setFactors((current) => ({ ...current, [factorId]: value }));
      setMessage(null);
    },
    setAudioEvaluation,
    setAudioBusy,
    capturing: audioBusy && inputMode === "microphone",
  };
}
