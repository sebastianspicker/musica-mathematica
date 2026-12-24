import type { FormEvent } from "react";
import type { EvaluationProvenance, FactorValue, InputMode, ObservableRecord } from "../../curriculum/contracts";
import type { LessonResponseField } from "../../learning/stages";

/** A run as the screen shows it: recorded, or the current settings before they are recorded. */
export type RunView = Readonly<{
  /** Its name everywhere on the page, such as "Run A". */
  id: string;
  recorded: boolean;
  source: EvaluationProvenance["source"];
  factors: Readonly<Record<string, FactorValue>>;
  /** Empty while a recording has not been analysed yet. */
  observables: readonly ObservableRecord[];
  note?: string;
}>;

/** Something that happened in the current stage. The number makes a repeated text count as new. */
export type InquiryMessage = Readonly<{ text: string; count: number }>;

export type DraftField = "prediction" | LessonResponseField;
export type ResponseStage = "perform" | "transfer" | "debrief";

export type LessonWorkbenchRuntimeView = Readonly<{
  /** One run, or two to compare. The earlier one comes first. */
  runs: readonly RunView[];
  /** Factors that differ between the two shown runs. */
  changedFactorIds: readonly string[];
  comparison: Readonly<{ valid: boolean; reason: string }>;
  /** What the shown result does not say. */
  limit: string | null;
  factors: Readonly<Record<string, FactorValue>>;
  inputMode: InputMode;
  /** False while a microphone or file source has nothing to record. */
  readyToRecord: boolean;
  message: InquiryMessage | null;
  note: string;
  recordLabel: string;
  /** Name of the last recorded run while it can still be taken back. */
  removableRun: string | null;
  draft: (field: DraftField) => string;
  keepDraft: (field: DraftField, text: string) => void;
  beginPrediction: () => void;
  changeInputMode: (mode: InputMode) => void;
  openComparison: () => void;
  openInterpretation: () => void;
  recordAnotherRun: () => void;
  recordCurrentRun: () => void;
  removeLatestRun: () => void;
  savePrediction: (event: FormEvent<HTMLFormElement>) => void;
  saveResponse: (event: FormEvent<HTMLFormElement>, field: LessonResponseField, nextStage: ResponseStage) => void;
  setNote: (note: string) => void;
  updateFactor: (factorId: string, value: FactorValue) => void;
}>;
