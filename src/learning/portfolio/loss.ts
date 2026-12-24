import { attemptKey, maximumResponseCodePoints, type LearningPortfolioV2 } from "./schema";

export type PortfolioLoss = Readonly<{
  lessons: number;
  runs: number;
  shortenedTexts: number;
  /** Everything else that is missing or different, such as a reading or a field of a newer version. */
  details: number;
}>;

type LessonName = Readonly<{ labId?: string; lessonId?: string }>;
export type LessonLoss = LessonName & Readonly<{
  /** False when nothing of this stored lesson was kept. */
  kept: boolean;
  runs: number;
  shortenedTexts: number;
  details: number;
}>;

/** What reading left out, per stored lesson: compares the parsed JSON with the portfolio made from it. */
export function lossByLesson(parsed: unknown, kept: LearningPortfolioV2): readonly LessonLoss[] {
  const stored = Object.values(record(record(parsed).attempts)).map(record);
  // Of two entries for one lesson only the last is kept.
  const last = new Map(stored.map((attempt) => [nameKey(attempt), attempt]));
  return stored.map((attempt): LessonLoss => {
    const { labId, lessonId } = attempt;
    const name = { ...(typeof labId === "string" ? { labId } : {}), ...(typeof lessonId === "string" ? { lessonId } : {}) };
    const key = nameKey(attempt);
    const result = key !== undefined && last.get(key) === attempt && Object.hasOwn(kept.attempts, key)
      ? kept.attempts[key]
      : undefined;
    if (!result) return { ...name, kept: false, runs: 0, shortenedTexts: 0, details: 0 };
    const trials = Array.isArray(attempt.trials) ? attempt.trials : [];
    const texts = [attempt.prediction, attempt.explanation, attempt.performanceReflection, attempt.transferResponse,
      ...trials.map((trial) => record(trial).note)];
    const runs = trials.length - result.trials.length;
    return {
      ...name, kept: true, runs, shortenedTexts: texts.filter(isTooLong).length,
      details: missingDetails(runs === 0 ? attempt : { ...attempt, trials: result.trials }, result),
    };
  });
}

export function describeLoss(parsed: unknown, kept: LearningPortfolioV2): PortfolioLoss {
  const losses = lossByLesson(parsed, kept);
  const extraFields = Object.keys(record(parsed)).filter((key) => !Object.hasOwn(kept, key)).length;
  return {
    lessons: losses.filter((loss) => !loss.kept).length,
    runs: losses.reduce((sum, loss) => sum + loss.runs, 0),
    shortenedTexts: losses.reduce((sum, loss) => sum + loss.shortenedTexts, 0),
    details: losses.reduce((sum, loss) => sum + loss.details, extraFields),
  };
}

export function isLossy({ lessons, runs, shortenedTexts, details }: PortfolioLoss): boolean {
  return lessons + runs + shortenedTexts + details > 0;
}

/** Fields that are rewritten without losing anything: curves are thinned, and times get one spelling. */
const rewrittenFields: ReadonlySet<string> = new Set(["trace", "updatedAt", "recordedAt"]);

/** Texts whose shortening is counted on its own. */
const answerFields: ReadonlySet<string> = new Set(["prediction", "explanation", "performanceReflection", "transferResponse", "note"]);

/** Goes only as deep as `kept`, whose shape is known; `stored` may be anything. */
function missingDetails(stored: unknown, kept: unknown): number {
  if (Array.isArray(kept)) {
    if (!Array.isArray(stored)) return 1;
    return stored.length === kept.length
      ? kept.reduce<number>((sum, item, index) => sum + missingDetails(stored[index], item), 0)
      : Math.abs(stored.length - kept.length);
  }
  if (typeof kept === "object" && kept !== null) {
    return Object.entries(record(stored)).reduce((sum, [key, value]) => {
      if (rewrittenFields.has(key) || answerFields.has(key) && isTooLong(value)) return sum;
      if (!Object.hasOwn(kept, key)) return isBlank(value) ? sum : sum + 1;
      return sum + missingDetails(value, (kept as Record<string, unknown>)[key]);
    }, 0);
  }
  if (stored === kept) return 0;
  return typeof stored === "string" && stored.trim() === kept ? 0 : 1;
}

function isBlank(value: unknown): boolean {
  return value === null || typeof value === "string" && value.trim() === "";
}

function nameKey({ labId, lessonId }: Record<string, unknown>): string | undefined {
  return typeof labId === "string" && typeof lessonId === "string" ? attemptKey(labId, lessonId) : undefined;
}

function isTooLong(value: unknown): boolean {
  if (typeof value !== "string" || value.length <= maximumResponseCodePoints) return false;
  return Array.from(value.trim()).length > maximumResponseCodePoints;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
}
