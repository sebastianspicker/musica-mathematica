import { audioAnalysisFactors, defaultFactorsFor, type EvaluationOutput, type FactorValue, type InputMode, type LessonDefinition } from "../../curriculum/contracts";
import type { LessonAttemptV2 } from "../portfolio/schema";

/** Resume the latest recorded factors (or an explicit initial view), falling back to lesson defaults. */
export function factorsForAttempt(
  lesson: LessonDefinition,
  attempt: LessonAttemptV2,
  initialFactors?: Readonly<Record<string, FactorValue>>,
): Record<string, FactorValue> {
  const defaults = defaultFactorsFor(lesson);
  const latest = initialFactors ?? attempt.trials.at(-1)?.factors;
  if (!latest) return defaults;
  return Object.fromEntries(lesson.factors.map((factor) => [factor.id, latest[factor.id] ?? defaults[factor.id]]));
}

/** Why the current result cannot be recorded; `audioBusy` is true while a capture or analysis runs. */
export function recordingBlocker(
  attempt: LessonAttemptV2,
  inputMode: InputMode,
  audioEvaluation: EvaluationOutput | null,
  lesson: LessonDefinition,
  audioBusy = false,
): string | undefined {
  if (attempt.stage !== "experiment") return "Open the experiment stage before recording a run.";
  if (inputMode === "synthetic") return undefined;
  if (audioBusy) return "Wait until the capture has finished.";
  if (audioEvaluation === null) return "Analyse a recording or an audio file before you record a run.";
  if (audioEvaluation.provenance.source !== inputMode) return "Analyse sound from the chosen source before you record a run.";
  if (audioAnalysisFactors(lesson).length === 0) return "In this lesson your own sound is only for exploring. Use the model for the two runs that you compare.";
  return undefined;
}
