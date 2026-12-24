import type { CurriculumLessonReader } from "../../curriculum/contracts";
import { continuesAttempt, hasWork } from "./aggregate";
import { utf8ByteLength } from "./compact";
import { migrateLegacyJson } from "./legacy/migration";
import { lossByLesson } from "./loss";
import { maximumRawPortfolioJsonBytes, type LearningPortfolioV2, type LessonAttemptV2 } from "./schema";
import { normalizePortfolio, sameJson, sanitizePortfolio } from "./validate";

export type ImportRejection =
  | "empty" | "too-large" | "not-json" | "not-a-portfolio"
  | "newer-version" | "old-record-unreadable" | "no-lessons" | "nothing-readable";

/** Lessons that are left out carry only their number, because a file can name them anything. */
export type FileIssue =
  | Readonly<{ kind: "unknown-lesson" | "unreadable-lesson"; count: number }>
  | Readonly<{ kind: "fewer-runs" | "shortened-text" | "left-out-details"; count: number; labId: string; lessonId: string }>;

export type PortfolioFile =
  | Readonly<{ status: "rejected"; reason: ImportRejection }>
  | Readonly<{ status: "ready"; source: "v2" | "v1"; portfolio: LearningPortfolioV2; issues: readonly FileIssue[] }>;

/** Reads the text of a chosen file, which nothing guarantees to be a portfolio; stores nothing. */
export function readPortfolioFile(raw: string, curriculum: CurriculumLessonReader, now: string): PortfolioFile {
  if (raw.trim() === "") return rejected("empty");
  if (utf8ByteLength(raw) > maximumRawPortfolioJsonBytes) return rejected("too-large");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return rejected("not-json");
  }
  if (typeof parsed !== "object" || parsed === null) return rejected("not-a-portfolio");
  const version = (parsed as { version?: unknown }).version;
  if (typeof version === "number" && version > 2) return rejected("newer-version");
  if (version === 1) return readOldRecord(raw, curriculum, now);

  const portfolio = normalizePortfolio(parsed, curriculum);
  if (!portfolio) return rejected("not-a-portfolio");
  const losses = lossByLesson(parsed, portfolio);
  const isKnown = ({ labId, lessonId }: { labId?: string; lessonId?: string }): boolean =>
    labId !== undefined && lessonId !== undefined && curriculum.lessonById(labId, lessonId) !== undefined;
  const missing = losses.filter((loss) => !loss.kept);
  // An entry that names no lesson at all is damaged; one that names another lesson belongs to another version.
  const unknown = missing.filter((loss) => loss.labId !== undefined && loss.lessonId !== undefined && !isKnown(loss)).length;
  const worked = withWork(portfolio);
  if (Object.keys(worked.attempts).length === 0) return rejected(missing.length > 0 ? "nothing-readable" : "no-lessons");
  return {
    status: "ready",
    source: "v2",
    portfolio: worked,
    issues: [
      ...counted("unknown-lesson", unknown),
      ...counted("unreadable-lesson", missing.length - unknown),
      ...losses.flatMap(({ kept, labId, lessonId, runs, shortenedTexts, details }): FileIssue[] => kept && labId !== undefined && lessonId !== undefined ? [
        ...(runs > 0 ? [{ kind: "fewer-runs" as const, count: runs, labId, lessonId }] : []),
        ...(shortenedTexts > 0 ? [{ kind: "shortened-text" as const, count: shortenedTexts, labId, lessonId }] : []),
        ...(details > 0 ? [{ kind: "left-out-details" as const, count: details, labId, lessonId }] : []),
      ] : []),
    ],
  };
}

function readOldRecord(raw: string, curriculum: CurriculumLessonReader, now: string): PortfolioFile {
  const migrated = migrateLegacyJson(raw, curriculum, now);
  if (!migrated) return rejected("old-record-unreadable");
  const portfolio = withWork(migrated.portfolio);
  const [attempt] = Object.values(portfolio.attempts);
  if (!attempt) return rejected("no-lessons");
  const { labId, lessonId } = attempt;
  return {
    status: "ready",
    source: "v1",
    portfolio,
    issues: migrated.droppedRuns > 0 ? [{ kind: "fewer-runs", count: migrated.droppedRuns, labId, lessonId }] : [],
  };
}

export type LessonChange = Readonly<{
  key: string;
  /** `add` and `continues` lose nothing here; `conflict` replaces work; `same` changes nothing. */
  kind: "add" | "conflict" | "continues" | "same";
  incoming: LessonAttemptV2;
  /** The attempt here, when it holds work of the learner. */
  current?: LessonAttemptV2;
}>;

/** One entry per lesson of the file. Attempts equal to those in `pristine`, the demo example, are not the learner's work.
 *  An `undated` file is an older record, which holds no times, so times are not compared. */
export function planPortfolioImport(
  current: LearningPortfolioV2,
  incoming: LearningPortfolioV2,
  pristine?: LearningPortfolioV2,
  undated = false,
): readonly LessonChange[] {
  return Object.entries(incoming.attempts).map(([key, fromFile]): LessonChange => {
    const here = current.attempts[key];
    if (!here) return { key, kind: "add", incoming: fromFile };
    const attempt = undated ? withTimesOf(here, fromFile) : fromFile;
    if (sameJson(here, attempt)) return { key, kind: "same", incoming: attempt, current: here };
    if (!hasWork(here) || sameJson(here, pristine?.attempts[key])) return { key, kind: "add", incoming: attempt };
    return { key, kind: continuesAttempt(attempt, here) ? "continues" : "conflict", incoming: attempt, current: here };
  });
}

function withTimesOf(here: LessonAttemptV2, attempt: LessonAttemptV2): LessonAttemptV2 {
  return {
    ...attempt,
    trials: attempt.trials.map((trial, index) => ({ ...trial, recordedAt: here.trials[index]?.recordedAt ?? trial.recordedAt })),
    updatedAt: here.updatedAt,
  };
}

/** Everything that loses nothing; replacing work is always the learner's own choice. */
export function defaultImportSelection(changes: readonly LessonChange[]): ReadonlySet<string> {
  return new Set(changes.filter(({ kind }) => kind === "add" || kind === "continues").map(({ key }) => key));
}

/** Takes whole selected lessons from the file; the open lesson and all other lessons stay. */
export function applyPortfolioImport(
  current: LearningPortfolioV2,
  incoming: LearningPortfolioV2,
  selected: ReadonlySet<string>,
  curriculum: CurriculumLessonReader,
): LearningPortfolioV2 {
  const taken = Object.entries(incoming.attempts).filter(([key]) => selected.has(key));
  return sanitizePortfolio({ ...current, attempts: { ...current.attempts, ...Object.fromEntries(taken) } }, curriculum);
}

function withWork(portfolio: LearningPortfolioV2): LearningPortfolioV2 {
  return { ...portfolio, attempts: Object.fromEntries(Object.entries(portfolio.attempts).filter(([, attempt]) => hasWork(attempt))) };
}

const rejected = (reason: ImportRejection): PortfolioFile => ({ status: "rejected", reason });
const counted = (kind: "unknown-lesson" | "unreadable-lesson", count: number): FileIssue[] => count > 0 ? [{ kind, count }] : [];
