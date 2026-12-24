import {
  assertEvaluationOutput,
  meterBiases,
  type DefinedDomain,
  type CurriculumLessonReader,
  type DomainDefinition,
  type EvaluationOutput,
  type FactorDefinition,
  type LessonDefinition,
  type LessonEvaluator,
  type LessonEvaluatorMap,
  type LessonPresentationMap,
  type ThreeLessons,
} from "./contracts";
import { assertFinitePresentation, assertPlayableSound, type LessonPresentation } from "./presentation";
import type { ClaimRecord, ResearchSource } from "./evidence";

export function defineDomain<const Lessons extends ThreeLessons>(
  definition: DomainDefinition<Lessons>,
  evaluators: LessonEvaluatorMap<Lessons>,
  presentations?: LessonPresentationMap<Lessons>,
): DefinedDomain<Lessons> {
  const domain = { definition, evaluators, ...(presentations ? { presentations } : {}) };
  assertValidDomainModule(domain);
  return domain;
}

export type CurriculumRegistry = CurriculumLessonReader & Readonly<{
  catalog: readonly DomainDefinition[];
  domainById: (domainId: string) => DomainDefinition | undefined;
  lessonById: (domainId: string, lessonId: string) => LessonDefinition | undefined;
  evaluatorFor: (domainId: string, lessonId: string) => LessonEvaluator;
  /** The lesson's own drawing and sound, or undefined when the domain supplies none. */
  presentationFor: (domainId: string, lessonId: string) => LessonPresentation | undefined;
}>;

export type CurriculumRegistryOptions = Readonly<{
  /** When given, every static claim and source reference must resolve through it. */
  evidence?: Readonly<{
    claimById: (id: string) => ClaimRecord | undefined;
    sourceById: (id: string) => ResearchSource | undefined;
  }>;
}>;

export function createCurriculumRegistry(
  domains: readonly DefinedDomain[],
  options: CurriculumRegistryOptions = {},
): CurriculumRegistry {
  if (domains.length === 0) throw new RangeError("Curriculum registry must include at least one domain.");

  const domainsById = new Map<string, DomainDefinition>();
  const lessonsByKey = new Map<string, LessonDefinition>();
  const evaluatorsByKey = new Map<string, LessonEvaluator>();
  const presentationsByKey = new Map<string, LessonPresentation>();
  const protocolIds = new Set<string>();
  const domainNumbers = new Set<number>();

  for (const domain of domains) {
    assertValidDomainModule(domain);
    const { definition, evaluators, presentations } = domain;
    if (domainsById.has(definition.id)) throw new RangeError(`Duplicate domain ID: ${definition.id}.`);
    if (domainNumbers.has(definition.number)) throw new RangeError(`Duplicate domain number: ${definition.number}.`);
    domainsById.set(definition.id, definition);
    domainNumbers.add(definition.number);

    for (const lesson of definition.lessons) {
      const key = lessonKey(definition.id, lesson.id);
      if (lessonsByKey.has(key)) throw new RangeError(`Duplicate lesson key: ${key}.`);
      if (protocolIds.has(lesson.protocol.id)) throw new RangeError(`Duplicate protocol ID: ${lesson.protocol.id}.`);
      if (options.evidence) assertResolvableEvidence(lesson, options.evidence);
      lessonsByKey.set(key, lesson);
      evaluatorsByKey.set(key, evaluators[lesson.id]);
      if (presentations) presentationsByKey.set(key, checkedPresentation(presentations[lesson.id]));
      protocolIds.add(lesson.protocol.id);
    }
  }

  const catalog = domains.map((domain) => domain.definition);
  const defaultLesson = catalog[0].lessons[0];

  return {
    catalog,
    defaultLesson,
    domainById: (domainId) => domainsById.get(domainId),
    lessonById: (domainId, lessonId) => lessonsByKey.get(lessonKey(domainId, lessonId)),
    evaluatorFor: (domainId, lessonId) => {
      const evaluator = evaluatorsByKey.get(lessonKey(domainId, lessonId));
      if (!evaluator) throw new RangeError(`No evaluator is registered for lesson ${lessonId}.`);
      return (factors) => {
        const evaluation = evaluator(factors);
        assertEvaluationOutput(evaluation);
        if (options.evidence) assertKnownClaims(evaluation, options.evidence);
        return evaluation;
      };
    },
    presentationFor: (domainId, lessonId) => presentationsByKey.get(lessonKey(domainId, lessonId)),
  };
}

function checkedPresentation(presentation: LessonPresentation): LessonPresentation {
  return {
    figure: (factors) => {
      const figure = presentation.figure(factors);
      assertFinitePresentation(figure, "figure");
      return figure;
    },
    sound: (factors, seconds) => {
      const sound = presentation.sound(factors, seconds);
      assertPlayableSound(sound, seconds);
      return sound;
    },
  };
}

const levels = ["foundation", "model", "critique"] as const;

function assertValidDomainModule(domain: DefinedDomain): void {
  const { definition, evaluators, presentations } = domain;
  if (!definition.id) throw new TypeError("Domain ID must be non-empty.");
  if (definition.lessons.length !== 3) throw new RangeError(`Domain ${definition.id} must define exactly three lessons.`);

  const lessonIds = new Set<string>();
  const lessonNumbers = new Set<number>();
  for (const lesson of definition.lessons) {
    if (!lesson.id) throw new TypeError(`Domain ${definition.id} contains a lesson with an empty ID.`);
    if (lesson.domainId !== definition.id) {
      throw new RangeError(`Lesson ${lesson.id} must belong to domain ${definition.id}.`);
    }
    if (lessonIds.has(lesson.id)) throw new RangeError(`Duplicate lesson key: ${lessonKey(definition.id, lesson.id)}.`);
    if (lessonNumbers.has(lesson.number)) throw new RangeError(`Domain ${definition.id} must number its lessons uniquely.`);
    if (levels[lesson.number - 1] !== lesson.level) throw new RangeError(`Lesson ${lesson.id} must be the ${levels[lesson.number - 1] ?? "first, second or third"} lesson of its domain.`);
    if (lesson.claimIds.length === 0) throw new RangeError(`Lesson ${lesson.id} must name at least one claim.`);
    if (!lesson.protocol.id) throw new TypeError(`Lesson ${lesson.id} must define a protocol ID.`);
    if (!Number.isFinite(lesson.protocol.durationSeconds) || lesson.protocol.durationSeconds <= 0) {
      throw new RangeError(`Lesson ${lesson.id} must define a finite positive protocol duration.`);
    }
    const seedFactorId = lesson.protocol.seed?.startsWith("factor:") ? lesson.protocol.seed.slice("factor:".length) : undefined;
    if (seedFactorId !== undefined && !lesson.factors.some((factor) => factor.id === seedFactorId)) {
      throw new RangeError(`Lesson ${lesson.id} protocol seed references unknown factor: ${seedFactorId}.`);
    }
    assertValidFactors(lesson);
    assertValidAudioSettings(lesson);
    assertValidSuggestedChange(lesson);
    lessonIds.add(lesson.id);
    lessonNumbers.add(lesson.number);
  }

  const evaluatorIds = Object.keys(evaluators);
  if (evaluatorIds.length !== lessonIds.size || evaluatorIds.some((lessonId) => !lessonIds.has(lessonId))) {
    throw new RangeError(`Evaluators for domain ${definition.id} must match its three lesson IDs exactly.`);
  }
  for (const lessonId of lessonIds) {
    if (typeof evaluators[lessonId] !== "function") {
      throw new TypeError(`Evaluator for lesson ${lessonId} must be a function.`);
    }
    if (presentations && !presentations[lessonId]) throw new RangeError(`Domain ${definition.id} supplies no presentation for lesson ${lessonId}.`);
  }
}

function assertValidSuggestedChange(lesson: LessonDefinition): void {
  const { factorId, value } = lesson.suggestedChange;
  const factor = lesson.factors.find((candidate) => candidate.id === factorId);
  if (!factor) throw new RangeError(`Lesson ${lesson.id} suggests a change to unknown factor: ${factorId}.`);
  const accepted = factor.kind === "number" ? typeof value === "number" && value >= factor.min && value <= factor.max && isOnGrid(value, factor)
    : factor.kind === "select" ? factor.options.some((option) => option.value === value)
      : typeof value === "boolean";
  if (!accepted || value === factor.defaultValue) {
    throw new RangeError(`Lesson ${lesson.id} must suggest an allowed value for ${factorId} that differs from its default.`);
  }
}

function assertKnownClaims(evaluation: EvaluationOutput, evidence: NonNullable<CurriculumRegistryOptions["evidence"]>): void {
  for (const { claimId, id } of evaluation.observables) {
    if (!evidence.claimById(claimId)) throw new RangeError(`Observable ${id} references unknown claim: ${claimId}.`);
  }
}

function assertResolvableEvidence(
  lesson: LessonDefinition,
  evidence: NonNullable<CurriculumRegistryOptions["evidence"]>,
): void {
  for (const claimId of lesson.claimIds) {
    const claim = evidence.claimById(claimId);
    if (!claim) throw new RangeError(`Lesson ${lesson.id} references unknown claim: ${claimId}.`);
    for (const sourceId of claim.sourceIds) {
      if (!evidence.sourceById(sourceId)) throw new RangeError(`Claim ${claimId} references unknown source: ${sourceId}.`);
    }
  }
  for (const sourceId of lesson.sourceIds) {
    if (!evidence.sourceById(sourceId)) throw new RangeError(`Lesson ${lesson.id} references unknown source: ${sourceId}.`);
  }
}

function assertValidAudioSettings(lesson: LessonDefinition): void {
  // Inspect every factor, including toggles, so definitions bypassing the factor types are still rejected at runtime.
  const audioFactors = lesson.factors.flatMap((factor) => {
    const setting: unknown = "audioSetting" in factor ? factor.audioSetting : undefined;
    return setting === undefined ? [] : [{ factor, setting }];
  });
  if (audioFactors.length === 0) return;
  if (!lesson.inputModes.some((mode) => mode === "microphone" || mode === "file")) {
    throw new RangeError(`Lesson ${lesson.id} defines an audio setting but accepts neither microphone nor file input.`);
  }
  const settings = new Set<unknown>();
  for (const { factor, setting } of audioFactors) {
    if (setting !== "onsetSensitivity" && setting !== "meterBias") {
      throw new RangeError(`Factor ${factor.id} has unknown audio setting ${String(setting)}.`);
    }
    if (factor.kind === "toggle") {
      throw new RangeError(`Audio setting ${setting} on factor ${factor.id} requires a number or select factor.`);
    }
    if (settings.has(setting)) throw new RangeError(`Lesson ${lesson.id} assigns audio setting ${setting} to more than one factor.`);
    settings.add(setting);
    if (setting === "onsetSensitivity" && factor.kind !== "number") {
      throw new RangeError(`Audio setting onsetSensitivity on factor ${factor.id} requires a number factor.`);
    }
    if (setting === "meterBias" && (factor.kind !== "select"
      || !factor.options.every((option) => meterBiases.some((bias) => bias === option.value)))) {
      throw new RangeError(`Audio setting meterBias on factor ${factor.id} requires a select factor with only mixed, duple, or triple options.`);
    }
  }
}

function assertValidFactors(lesson: LessonDefinition): void {
  const lessonId = lesson.id;
  const factors: readonly FactorDefinition[] = lesson.factors;
  const factorIds = new Set<string>();
  for (const factor of factors) {
    if (!factor.id) throw new TypeError(`Lesson ${lessonId} contains a factor with an empty ID.`);
    if (factorIds.has(factor.id)) throw new RangeError(`Lesson ${lessonId} contains duplicate factor ID: ${factor.id}.`);
    factorIds.add(factor.id);

    switch (factor.kind) {
      case "number":
        if (![factor.min, factor.max, factor.step, factor.defaultValue].every(Number.isFinite)
          || factor.min > factor.max
          || factor.defaultValue < factor.min
          || factor.defaultValue > factor.max
          || factor.step <= 0) {
          throw new RangeError(`Number factor ${factor.id} must have finite bounds, an in-range default, and a positive step.`);
        }
        // The field refuses values between two steps, so a learner could not return to such a value.
        if (!isOnGrid(factor.defaultValue, factor) || !isOnGrid(factor.max, factor)) throw new RangeError(`Number factor ${factor.id} must reach its default and its maximum in whole steps.`);
        break;
      case "select": {
        const optionValues = new Set<string>();
        for (const option of factor.options) {
          if (optionValues.has(option.value)) throw new RangeError(`Select factor ${factor.id} contains duplicate option: ${option.value}.`);
          optionValues.add(option.value);
        }
        if (!optionValues.has(factor.defaultValue)) {
          throw new RangeError(`Select factor ${factor.id} must use one of its options as the default.`);
        }
        break;
      }
      case "toggle":
        break;
    }
  }
}

function isOnGrid(value: number, { min, step }: Readonly<{ min: number; step: number }>): boolean {
  const steps = (value - min) / step;
  return Math.abs(steps - Math.round(steps)) < 1e-6;
}

function lessonKey(domainId: string, lessonId: string): string {
  return `${domainId}\u0000${lessonId}`;
}
