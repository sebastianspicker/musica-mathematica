import type { LessonPresentation } from "./presentation";

/**
 * Curriculum definitions deliberately describe learning content and its
 * evaluator boundary only. Routes and persisted portfolio records belong to
 * their respective application boundaries.
 */
export type FactorValue = string | number | boolean;

export type CurriculumDomainId =
  | "phase-proportion"
  | "ensemble-dynamics"
  | "rhythm-meter"
  | "pitch-tuning"
  | "harmony-geometry"
  | "timbre-acoustics"
  | "probability-form"
  | "measurement-inference";

export type InputMode = "synthetic" | "microphone" | "file";

export type NumberFactor = Readonly<{
  id: string;
  kind: "number";
  label: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  unit?: string;
  help: string;
  audioSetting?: "onsetSensitivity";
}>;

export type SelectFactor = Readonly<{
  id: string;
  kind: "select";
  label: string;
  defaultValue: string;
  options: readonly Readonly<{ value: string; label: string }>[];
  help: string;
  audioSetting?: "meterBias";
}>;

export type ToggleFactor = Readonly<{
  id: string;
  kind: "toggle";
  label: string;
  defaultValue: boolean;
  help: string;
}>;

export type FactorDefinition = NumberFactor | SelectFactor | ToggleFactor;

export type ObservableRecord = Readonly<{
  id: string;
  label: string;
  value: number | string;
  unit: string | null;
  aggregation: "instantaneous" | "terminal-mean" | "range" | "distribution";
  claimId: string;
  precision?: number;
}>;

export type TracePoint = Readonly<{
  x: number;
  y: number;
  series: string;
}>;

export type TraceAxes = Readonly<{
  x: Readonly<{ label: string; unit: string | null }>;
  y: Readonly<{ label: string; unit: string | null }>;
}>;

export type EvaluationProvenance = Readonly<{
  source: "model" | InputMode;
  calibration: "uncalibrated";
  method: string;
  sampleRateHz?: number;
  frameSize?: number;
  hopSize?: number;
  droppedFrames?: number;
  /** Random id of one capture or decoded file range; it says nothing about the audio or its file. */
  segmentId?: string;
}>;

export type EvaluationOutput = Readonly<{
  headline: string;
  result: string;
  observables: readonly ObservableRecord[];
  trace: readonly TracePoint[];
  traceAxes: TraceAxes;
  visualKind: "phase" | "pulse" | "spectrum" | "pitch" | "network" | "distribution" | "measurement";
  annotation: string;
  provenance: EvaluationProvenance;
}>;

export type LessonDefinition = Readonly<{
  id: string;
  domainId: CurriculumDomainId;
  number: 1 | 2 | 3;
  level: "foundation" | "model" | "critique";
  title: string;
  shortTitle: string;
  question: string;
  objective: string;
  equation: string;
  equationCaption: string;
  predictionPrompt: string;
  experimentPrompt: string;
  interpretationPrompt: string;
  transferPrompt: string;
  /** A task away from the screen; it must differ from the transfer prompt. */
  performPrompt: string;
  /** The one-factor change the experiment prompt suggests. Its control comes first, and it must move an observable. */
  suggestedChange: Readonly<{ factorId: string; value: FactorValue }>;
  /** The readings that answer the lesson's question, shown large. */
  keyObservableIds: readonly string[];
  factors: readonly FactorDefinition[];
  claimIds: readonly string[];
  sourceIds: readonly string[];
  protocol: Readonly<{
    id: string;
    deterministic: boolean;
    durationSeconds: number;
    seed?: string;
  }>;
  inputModes: readonly InputMode[];
}>;

/** Minimal curriculum dependency required by learning records. */
export type CurriculumLessonReader = Readonly<{
  defaultLesson: LessonDefinition;
  lessonById: (domainId: string, lessonId: string) => LessonDefinition | undefined;
}>;

export type ThreeLessons = readonly [LessonDefinition, LessonDefinition, LessonDefinition];

export type DomainDefinition<Lessons extends ThreeLessons = ThreeLessons> = Readonly<{
  id: CurriculumDomainId;
  number: number;
  title: string;
  shortTitle: string;
  mark: string;
  description: string;
  lessons: Lessons;
}>;

export type LessonEvaluator = (
  factors: Readonly<Record<string, FactorValue>>,
) => EvaluationOutput;

export type LessonEvaluatorMap<Lessons extends ThreeLessons> = Readonly<{
  [LessonId in Lessons[number]["id"]]: LessonEvaluator;
}>;

export type LessonPresentationMap<Lessons extends ThreeLessons> = Readonly<{
  [LessonId in Lessons[number]["id"]]: LessonPresentation;
}>;

export type DefinedDomain<Lessons extends ThreeLessons = ThreeLessons> = Readonly<{
  definition: DomainDefinition<Lessons>;
  evaluators: LessonEvaluatorMap<Lessons>;
  presentations?: LessonPresentationMap<Lessons>;
}>;

export function defaultFactorsFor(lesson: LessonDefinition): Record<string, FactorValue> {
  return Object.fromEntries(lesson.factors.map((factor) => [factor.id, factor.defaultValue]));
}

export type MeterBias = "mixed" | "duple" | "triple";

export const meterBiases: readonly MeterBias[] = ["mixed", "duple", "triple"];

/** Factors fed into local audio analysis; a lesson is audio-comparable exactly when this is non-empty. */
export function audioAnalysisFactors(lesson: Pick<LessonDefinition, "factors">): readonly (NumberFactor | SelectFactor)[] {
  return lesson.factors.filter((factor): factor is NumberFactor | SelectFactor => factor.kind !== "toggle" && factor.audioSetting !== undefined);
}

export type AudioAnalysisSettings = Readonly<{
  onsetSensitivity?: number;
  meterBias?: MeterBias;
}>;

/** Local audio-analysis settings carried by the lesson's audio factors at the given factor values. */
export function audioAnalysisSettings(
  lesson: Pick<LessonDefinition, "factors">,
  factors: Readonly<Record<string, FactorValue>>,
): AudioAnalysisSettings {
  const settings: { onsetSensitivity?: number; meterBias?: MeterBias } = {};
  for (const factor of audioAnalysisFactors(lesson)) {
    const value = factors[factor.id];
    if (factor.audioSetting === "onsetSensitivity" && typeof value === "number") settings.onsetSensitivity = value;
    if (factor.audioSetting === "meterBias" && meterBiases.some((bias) => bias === value)) settings.meterBias = value as MeterBias;
  }
  return settings;
}

/** Protocol convention: a seed of "factor:<id>" means "use that factor's current value". */
export function seedForTrial(lesson: LessonDefinition, factors: Readonly<Record<string, FactorValue>>): string {
  if (lesson.protocol.seed?.startsWith("factor:")) {
    const id = lesson.protocol.seed.slice("factor:".length);
    return String(new Map(Object.entries(factors)).get(id) ?? "unspecified");
  }
  return lesson.protocol.seed ?? "unspecified";
}

export function isEvaluationOutput(value: unknown): value is EvaluationOutput {
  if (!isRecord(value)
    || !isFiniteText(value.headline)
    || !isFiniteText(value.result)
    || !Array.isArray(value.observables)
    || !Array.isArray(value.trace)
    || !isTraceAxes(value.traceAxes)
    || !isVisualKind(value.visualKind)
    || !isFiniteText(value.annotation)) return false;
  return value.observables.every(isObservableRecord)
    && new Set(value.observables.map(({ id }) => id)).size === value.observables.length
    && value.trace.every(isTracePoint)
    && isProvenance(value.provenance);
}

export function assertEvaluationOutput(value: unknown): asserts value is EvaluationOutput {
  if (!isEvaluationOutput(value)) {
    throw new TypeError("Evaluator must return a finite EvaluationOutput.");
  }
}

function isObservableRecord(value: unknown): value is ObservableRecord {
  return isRecord(value)
    && typeof value.id === "string"
    && typeof value.label === "string"
    && (isFiniteText(value.value) || (typeof value.value === "number" && Number.isFinite(value.value)))
    && (typeof value.unit === "string" || value.unit === null)
    && isAggregation(value.aggregation)
    && typeof value.claimId === "string"
    && (value.precision === undefined || (typeof value.precision === "number"
      && Number.isInteger(value.precision) && value.precision >= 0 && value.precision <= 100));
}

// Evaluators build text with template strings, so a non-finite number can hide inside it.
function isFiniteText(value: unknown): value is string {
  return typeof value === "string" && !/\b(?:NaN|Infinity)\b/.test(value);
}

export function isAggregation(value: unknown): value is ObservableRecord["aggregation"] {
  return value === "instantaneous" || value === "terminal-mean" || value === "range" || value === "distribution";
}

function isTracePoint(value: unknown): value is TracePoint {
  return isRecord(value)
    && typeof value.x === "number" && Number.isFinite(value.x)
    && typeof value.y === "number" && Number.isFinite(value.y)
    && typeof value.series === "string";
}

function isTraceAxes(value: unknown): value is TraceAxes {
  return isRecord(value) && isTraceAxis(value.x) && isTraceAxis(value.y);
}

function isTraceAxis(value: unknown): boolean {
  return isRecord(value) && typeof value.label === "string" && (typeof value.unit === "string" || value.unit === null);
}

function isVisualKind(value: unknown): value is EvaluationOutput["visualKind"] {
  return value === "phase" || value === "pulse" || value === "spectrum" || value === "pitch"
    || value === "network" || value === "distribution" || value === "measurement";
}

export function isProvenanceSource(value: unknown): value is EvaluationProvenance["source"] {
  return value === "model" || value === "synthetic" || value === "microphone" || value === "file";
}

function isProvenance(value: unknown): value is EvaluationProvenance {
  return isRecord(value)
    && isProvenanceSource(value.source)
    && value.calibration === "uncalibrated"
    && typeof value.method === "string"
    && optionalFiniteNumber(value.sampleRateHz)
    && optionalFiniteNumber(value.frameSize)
    && optionalFiniteNumber(value.hopSize)
    && optionalFiniteNumber(value.droppedFrames)
    && (value.segmentId === undefined || typeof value.segmentId === "string");
}

function optionalFiniteNumber(value: unknown): boolean {
  return value === undefined || (typeof value === "number" && Number.isFinite(value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
