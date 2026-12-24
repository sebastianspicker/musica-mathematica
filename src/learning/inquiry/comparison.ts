import { audioAnalysisFactors, type FactorDefinition, type FactorValue } from "../../curriculum/contracts";
import type { TrialSnapshotV2 } from "../portfolio/schema";

export type TrialComparisonAssessment = Readonly<{ valid: boolean; changedFactorIds: readonly string[]; reason: string }>;

/** UI-independent controlled A/B comparison rules. */
type ComparisonLesson = Readonly<{ id: string; factors: readonly FactorDefinition[] }>;
export function assessTrialComparison(lesson: ComparisonLesson, trials: readonly TrialSnapshotV2[]): TrialComparisonAssessment {
  const left = trials.at(-2);
  const right = trials.at(-1);
  if (!left || !right) return { valid: false, changedFactorIds: [], reason: "Record two runs before comparing them." };
  if (left.lessonId !== lesson.id || right.lessonId !== lesson.id) return failure("Both runs must belong to this lesson.");
  if (left.protocolId !== right.protocolId) return failure("Both runs must use the same lesson protocol. Record two runs with the current protocol.");
  if (left.provenance.source !== right.provenance.source) return failure("Both runs must use the same source.");
  if (!settingsEqual(left, right)) return failure("Both recordings must use the same sample rate, frame size and hop size.");
  if (isRecorded(left) && (!left.provenance.segmentId || left.provenance.segmentId !== right.provenance.segmentId)) return failure("Both runs must use the same recording. Analyze one recording twice, changing only the setting.");
  if (observableSignature(left) !== observableSignature(right)) return failure("These runs come from different versions of this lesson. Record two new runs to compare.");
  const changedIds = changedFactorIds(comparedFactorIds(lesson, left, right), left.factors, right.factors);
  if (changedIds.length === 0) return { valid: false, changedFactorIds: changedIds, reason: "Change one setting before recording the next run." };
  if (changedIds.length > 1) {
    const labels = changedIds.map((id) => lesson.factors.find((factor) => factor.id === id)?.label ?? id);
    return { valid: false, changedFactorIds: changedIds, reason: `For a controlled comparison, change one setting only. Changed: ${labels.join(", ")}.` };
  }
  const audioFactors = audioAnalysisFactors(lesson);
  if (isRecorded(left) && audioFactors.length === 0) return { valid: false, changedFactorIds: changedIds, reason: "In this lesson a recording is described, not compared. Use the model to compare two runs." };
  if (isRecorded(left) && !audioFactors.some((factor) => factor.id === changedIds[0])) return { valid: false, changedFactorIds: changedIds, reason: `With a recording, change only ${audioFactors.map((factor) => factor.label).join(" or ")} between two runs.` };
  const label = lesson.factors.find((factor) => factor.id === changedIds[0])?.label ?? changedIds[0];
  return { valid: true, changedFactorIds: changedIds, reason: `Controlled comparison ready: only ${label} changed.` };
}

const failure = (reason: string): TrialComparisonAssessment => ({ valid: false, changedFactorIds: [], reason });
const isRecorded = (trial: TrialSnapshotV2): boolean => trial.provenance.source === "microphone" || trial.provenance.source === "file";
const settingsEqual = (left: TrialSnapshotV2, right: TrialSnapshotV2): boolean => left.provenance.sampleRateHz === right.provenance.sampleRateHz && left.provenance.frameSize === right.provenance.frameSize && left.provenance.hopSize === right.provenance.hopSize;
/** A corrected lesson can report other readings than it did when an older run was stored. */
const observableSignature = (trial: TrialSnapshotV2): string => JSON.stringify(trial.observables.map(({ id, unit, aggregation }) => [id, unit, aggregation]));
/** The lesson's factors and any others stored with the runs, without the settings kept from the older ensemble record. */
const comparedFactorIds = (lesson: ComparisonLesson, left: TrialSnapshotV2, right: TrialSnapshotV2): readonly string[] =>
  [...new Set([...lesson.factors.map((factor) => factor.id), ...[left, right].flatMap((trial) => Object.keys(trial.factors)).filter((id) => !id.startsWith("v1."))])];
/** Ids among `factorIds` whose value differs between two trials (numbers compare within 1e-9). */
export function changedFactorIds(factorIds: readonly string[], leftFactors: Readonly<Record<string, FactorValue>>, rightFactors: Readonly<Record<string, FactorValue>>): readonly string[] {
  return factorIds.filter((id) => !valuesEqual(leftFactors[id], rightFactors[id]));
}
const valuesEqual = (left: FactorValue | undefined, right: FactorValue | undefined): boolean => typeof left === "number" && typeof right === "number" ? Math.abs(left - right) < 1e-9 : left === right;
