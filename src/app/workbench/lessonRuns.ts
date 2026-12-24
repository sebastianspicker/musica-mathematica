/** Decides which runs a lesson shows and what each of them looks and sounds like. */
import type { EvaluationOutput, FactorValue, InputMode, LessonDefinition } from "../../curriculum/contracts";
import type { FigureSpec, LessonPresentation, LessonSound } from "../../curriculum/presentation";
import { changedFactorIds } from "../../learning/inquiry/comparison";
import type { LessonAttemptV2, TrialSnapshotV2 } from "../../learning/portfolio/schema";
import type { FigureRun } from "../../ui/figures/geometry";
import { runCaption } from "../../ui/format";
import type { RunView } from "../../ui/workbench/types";

export type CurrentSettings = Readonly<{
  label: string;
  factors: Readonly<Record<string, FactorValue>>;
  inputMode: InputMode;
  /** Null while a recording has not been analysed yet. */
  evaluation: EvaluationOutput | null;
}>;

export const isMeasuredRun = ({ source }: Pick<RunView, "source">): boolean => source === "microphone" || source === "file";
const factorIds = (lesson: LessonDefinition): readonly string[] => lesson.factors.map((factor) => factor.id);

/** In the experiment the current settings stand next to the last recorded run; afterwards the last two recorded runs stay. */
export function shownRuns(lesson: LessonDefinition, attempt: LessonAttemptV2, current: CurrentSettings): readonly RunView[] {
  const recorded = attempt.trials.map(recordedRun);
  if (attempt.stage !== "experiment") return recorded.slice(-2);
  const latest = recorded.at(-1);
  const unchanged = latest !== undefined
    && isMeasuredRun(latest) === (current.inputMode !== "synthetic")
    && changedFactorIds(factorIds(lesson), latest.factors, current.factors).length === 0;
  // Just after the second recording the two recorded runs are what the learner wants to see.
  if (recorded.length >= 2 && unchanged) return recorded.slice(-2);
  const preview: RunView = {
    id: current.label,
    recorded: false,
    source: current.inputMode === "synthetic" ? "model" : current.inputMode,
    factors: current.factors,
    observables: current.evaluation?.observables ?? [],
  };
  return latest ? [latest, preview] : [preview];
}

function recordedRun(trial: TrialSnapshotV2): RunView {
  const { id, provenance: { source }, factors, observables, note } = trial;
  return { id, recorded: true, source, factors, observables, ...(note ? { note } : {}) };
}

export function changedBetween(lesson: LessonDefinition, runs: readonly RunView[]): readonly string[] {
  return runs.length === 2 ? changedFactorIds(factorIds(lesson), runs[0].factors, runs[1].factors) : [];
}

export type RunPicture = Readonly<{ run: FigureRun; sound: LessonSound }>;

/** The drawing and the score of model runs, computed again from their settings. */
export function picturesOf(lesson: LessonDefinition, presentation: LessonPresentation, runs: readonly RunView[]): readonly RunPicture[] {
  const changed = changedBetween(lesson, runs);
  const named = changed.length > 0 ? changed.slice(0, 2) : [lesson.suggestedChange.factorId];
  return runs.flatMap((run): RunPicture[] => {
    const drawn = safely(() => ({
      figure: presentation.figure(run.factors),
      sound: presentation.sound(run.factors, lesson.protocol.durationSeconds),
    }));
    if (!drawn) return [];
    const caption = lesson.factors.filter((factor) => named.includes(factor.id)).map((factor) => runCaption(factor, run.factors[factor.id])).join(", ");
    return [{ run: { label: run.id, caption, recorded: run.recorded, figure: drawn.figure }, sound: drawn.sound }];
  });
}

/** Settings of an old record can lie outside what a drawing supports; the numbers of that run still show. */
function safely(draw: () => Readonly<{ figure: FigureSpec; sound: LessonSound }>): Readonly<{ figure: FigureSpec; sound: LessonSound }> | null {
  try {
    return draw();
  } catch {
    return null;
  }
}
