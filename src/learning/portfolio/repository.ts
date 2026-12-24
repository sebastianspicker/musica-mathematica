import type { CurriculumLessonReader } from "../../curriculum/contracts";
import { migrateLegacyJson, type LegacyMigration } from "./legacy/migration";
import { continuesAttempt, createPortfolio, hasWork } from "./aggregate";
import {
  preparePortfolio,
  type PortfolioNormalizationStatus,
  utf8ByteLength,
} from "./compact";
import { describeLoss, isLossy, type PortfolioLoss } from "./loss";
import {
  legacyPortfolioStorageKey,
  maximumRawPortfolioJsonBytes,
  portfolioStorageKey,
  portfolioBackupStorageKey,
  type StoragePort,
  type LearningPortfolioV2,
} from "./schema";
import { normalizePortfolio } from "./validate";

export type PortfolioPersistenceStatus =
  | "not-needed"
  | "saved"
  | "failed"
  | "unavailable"
  | "disabled";

export type PortfolioLoadResult = Readonly<{
  portfolio: LearningPortfolioV2;
  source: "v2" | "legacy" | "empty";
  normalizationStatus: PortfolioNormalizationStatus;
  persistenceStatus: PortfolioPersistenceStatus;
  automaticPersistenceEnabled: boolean;
  /** True when the stored record holds more than this version could open. */
  incomplete?: boolean;
  notice?: string;
}>;

export type PortfolioSaveResult = Readonly<{
  portfolio?: LearningPortfolioV2;
  normalizationStatus: PortfolioNormalizationStatus;
  persistenceStatus: PortfolioPersistenceStatus;
  /** The stored text, when it was saved. */
  json?: string;
  byteLength?: number;
  notice?: string;
}>;

type StoredValue =
  | Readonly<{ status: "missing" }>
  | Readonly<{ status: "failed" }>
  | Readonly<{ status: "oversized" }>
  | Readonly<{ status: "available"; raw: string }>;

/** The stored texts exactly as they are, so a learner can download what this version cannot open. */
export type StoredOriginals = Readonly<{ current: string | null; backup: string | null; older: string | null }>;

export function readStoredOriginals(storage: StoragePort | undefined): StoredOriginals {
  const read = (key: string): string | null => {
    try {
      return storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  };
  const older = read(legacyPortfolioStorageKey);
  return { current: read(portfolioStorageKey) ?? older, backup: read(portfolioBackupStorageKey), older };
}

const STORAGE_UNAVAILABLE_NOTICE =
  "Browser storage is unavailable. Export the portfolio before leaving.";
const STORAGE_FULL_NOTICE =
  "This browser's storage for this site is full, so new work is not being saved. Export your portfolio now.";
const PORTFOLIO_TOO_LARGE_NOTICE =
  "Your portfolio is larger than this browser can keep. Export it, then remove lessons you no longer need.";
const SAVING_OFF_ADVICE =
  "Saving is off so nothing is overwritten. Download the original data first. Then you can clear local work to turn saving on again.";
const RECOVERY_NOTICE = `The saved data is too large to open. ${SAVING_OFF_ADVICE}`;
const UNREADABLE_BLOCKED_NOTICE = `The saved data could not be read. ${SAVING_OFF_ADVICE}`;
const UNREADABLE_NOTICE =
  "Saved learning data could not be read, so a new portfolio was started. A copy of the unreadable data was kept in this browser until you clear local work.";
const DROPPED_WITH_COPY_NOTICE =
  "Some saved lessons could not be opened by this version and were left out. A copy of the original data was kept in this browser until you clear local work.";
// Autosave writes only the v2 key, so the older record stays until local work is cleared.
const LEGACY_UNCONVERTIBLE_NOTICE =
  "Learning data saved by an older version could not be converted, so a new portfolio was started. The older data was left unchanged in this browser until you clear local work. You can download it under My learning.";
export const portfolioNormalizationNotice =
  "Portfolio content was trimmed to browser-safe limits before saving.";

/** Persistence boundary: all browser access is injected through StoragePort. */
export function loadPortfolioDetailed(
  storage: StoragePort | undefined,
  curriculum: CurriculumLessonReader,
  now = new Date().toISOString(),
): PortfolioLoadResult {
  if (!storage) return unavailableLoad(curriculum);

  const storedV2 = readStoredValue(storage, portfolioStorageKey);
  if (storedV2.status === "failed") return unavailableLoad(curriculum);
  if (storedV2.status === "oversized") return blockedLoad(curriculum);
  if (storedV2.status === "available") {
    const loaded = loadPreparedV2(storedV2.raw, storage, curriculum);
    if (loaded) return loaded;
    // The next save replaces the unreadable value, so keep a copy first or do not save at all.
    if (!backUpStoredPortfolio(storage, storedV2.raw, createPortfolio(curriculum), curriculum)) return blockedLoad(curriculum, UNREADABLE_BLOCKED_NOTICE);
  }
  const unreadable = storedV2.status === "available";

  const storedLegacy = readStoredValue(storage, legacyPortfolioStorageKey);
  if (storedLegacy.status === "failed") return unavailableLoad(curriculum);
  if (storedLegacy.status === "oversized") return blockedLoad(curriculum);
  let legacyUnconvertible = false;
  if (storedLegacy.status === "available") {
    const migrated = migrateLegacyJson(storedLegacy.raw, curriculum, now);
    if (migrated) {
      const loaded = loadMigrated(migrated, storage, curriculum);
      return unreadable ? withUnreadableNotice(loaded) : loaded;
    }
    legacyUnconvertible = true;
  }

  const empty: PortfolioLoadResult = {
    portfolio: createPortfolio(curriculum),
    source: "empty",
    normalizationStatus: unreadable ? "invalid" : "unchanged",
    persistenceStatus: "not-needed",
    automaticPersistenceEnabled: true,
    ...(legacyUnconvertible ? { notice: LEGACY_UNCONVERTIBLE_NOTICE } : {}),
  };
  return unreadable ? withUnreadableNotice(empty) : empty;
}

export function savePortfolioDetailed(
  portfolio: LearningPortfolioV2,
  storage: StoragePort | undefined,
  curriculum: CurriculumLessonReader,
): PortfolioSaveResult {
  const prepared = preparePortfolio(portfolio, curriculum);
  if (!prepared.portfolio || !prepared.json || prepared.normalizationStatus === "blocked") {
    return {
      portfolio: prepared.portfolio,
      normalizationStatus: prepared.normalizationStatus,
      persistenceStatus: "disabled",
      byteLength: prepared.byteLength,
      notice: prepared.normalizationStatus === "blocked" ? PORTFOLIO_TOO_LARGE_NOTICE : undefined,
    };
  }
  if (!storage) {
    return {
      portfolio: prepared.portfolio,
      normalizationStatus: prepared.normalizationStatus,
      persistenceStatus: "unavailable",
      byteLength: prepared.byteLength,
      notice: STORAGE_UNAVAILABLE_NOTICE,
    };
  }

  try {
    storage.setItem(portfolioStorageKey, prepared.json);
    return {
      portfolio: prepared.portfolio,
      normalizationStatus: prepared.normalizationStatus,
      persistenceStatus: "saved",
      json: prepared.json,
      byteLength: prepared.byteLength,
      ...noticeFor(prepared.normalizationStatus, describeLoss(portfolio, prepared.portfolio)),
    };
  } catch (error) {
    return {
      portfolio: prepared.portfolio,
      normalizationStatus: prepared.normalizationStatus,
      persistenceStatus: "failed",
      byteLength: prepared.byteLength,
      notice: writeFailureNotice(error),
    };
  }
}

export type PortfolioClearResult = "cleared" | "no-storage" | "failed";

export function clearPortfolio(storage: StoragePort | undefined): PortfolioClearResult {
  if (!storage) return "no-storage";
  const removed: (readonly [string, string])[] = [];
  try {
    // The older record goes first: another tab that reads in between must not take it for the current one.
    for (const key of [legacyPortfolioStorageKey, portfolioStorageKey, portfolioBackupStorageKey]) {
      const raw = storage.getItem(key);
      storage.removeItem(key);
      if (raw !== null) removed.push([key, raw]);
    }
    return "cleared";
  } catch {
    // All or nothing: put back what was already removed.
    for (const [key, raw] of removed) writeItem(storage, key, raw);
    return "failed";
  }
}

export type PortfolioExport = Readonly<{ json: string; lessons: number; runs: number }>;

export function exportPortfolioJson(
  portfolio: LearningPortfolioV2,
  curriculum: CurriculumLessonReader,
): PortfolioExport | undefined {
  // A file has no size limit, so it holds everything, also what this browser could not keep.
  const complete = normalizePortfolio(portfolio, curriculum);
  if (!complete) return undefined;
  const attempts = Object.values(complete.attempts);
  return {
    json: JSON.stringify(complete),
    lessons: attempts.filter(hasWork).length,
    runs: attempts.reduce((sum, attempt) => sum + attempt.trials.length, 0),
  };
}

export type ImportCommitResult =
  | Readonly<{ status: "saved"; portfolio: LearningPortfolioV2; json: string; copy: "not-needed" | "kept" }>
  | Readonly<{ status: "copy-needed" }>
  | Readonly<{ status: "too-large" | "save-failed" }>;

/** Saves an import as one write, and first keeps the complete current portfolio when the import replaces work in it. */
export function commitPortfolioImport(
  storage: StoragePort,
  { current, next, replacesWork, currentWasDownloaded }: Readonly<{
    current: LearningPortfolioV2;
    next: LearningPortfolioV2;
    replacesWork: boolean;
    currentWasDownloaded: boolean;
  }>,
  curriculum: CurriculumLessonReader,
): ImportCommitResult {
  const prepared = preparePortfolio(next, curriculum);
  // An import never shortens what is already here, so a result that needs thinning is refused too.
  if (!prepared.portfolio || !prepared.json || prepared.normalizationStatus === "compacted") return { status: "too-large" };

  const copyNeeded = replacesWork && !currentWasDownloaded;
  let earlierCopy: string | null = null;
  if (copyNeeded) {
    earlierCopy = readStoredOriginals(storage).backup;
    if (!backUpStoredPortfolio(storage, JSON.stringify(current), current, curriculum)) return { status: "copy-needed" };
  }
  if (writeItem(storage, portfolioStorageKey, prepared.json)) {
    if (copyNeeded) restoreBackup(storage, earlierCopy);
    return { status: "save-failed" };
  }
  return { status: "saved", portfolio: prepared.portfolio, json: prepared.json, copy: copyNeeded ? "kept" : "not-needed" };
}

function restoreBackup(storage: StoragePort, raw: string | null): void {
  try {
    if (raw === null) storage.removeItem(portfolioBackupStorageKey);
    else storage.setItem(portfolioBackupStorageKey, raw);
  } catch {
    // The copy then holds the current portfolio, which is still complete in the main key.
  }
}

function loadPreparedV2(
  raw: string,
  storage: StoragePort,
  curriculum: CurriculumLessonReader,
): PortfolioLoadResult | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  const prepared = preparePortfolio(parsed, curriculum);
  if (!prepared.portfolio) return undefined;
  // Rewriting drops what this build cannot keep, such as attempts for lessons added later; copy the original first.
  const loss = describeLoss(parsed, prepared.portfolio);
  const incomplete = isLossy(loss);
  const shouldPersist = raw !== prepared.json;
  const copied = incomplete && backUpStoredPortfolio(storage, raw, prepared.portfolio, curriculum);
  if (incomplete && !copied) {
    return {
      portfolio: prepared.portfolio,
      source: "v2",
      normalizationStatus: prepared.normalizationStatus,
      persistenceStatus: "disabled",
      automaticPersistenceEnabled: false,
      incomplete,
      notice: `Some saved ${loss.lessons > 0 ? "lessons" : loss.runs > 0 ? "runs" : "texts or details"} cannot be opened by this version. ${SAVING_OFF_ADVICE}`,
    };
  }
  if (!prepared.json) {
    // Everything is open here and the stored value stays, so saving may resume once the portfolio is smaller.
    return {
      portfolio: prepared.portfolio,
      source: "v2",
      normalizationStatus: "blocked",
      persistenceStatus: "disabled",
      automaticPersistenceEnabled: true,
      incomplete,
      notice: PORTFOLIO_TOO_LARGE_NOTICE,
    };
  }
  const writeFailure = shouldPersist ? writeItem(storage, portfolioStorageKey, prepared.json) : undefined;
  return {
    portfolio: prepared.portfolio,
    source: "v2",
    normalizationStatus: prepared.normalizationStatus,
    persistenceStatus: writeFailure ? "failed" : shouldPersist ? "saved" : "not-needed",
    automaticPersistenceEnabled: true,
    incomplete,
    ...writeFailure ?? noticeFor(prepared.normalizationStatus, loss),
  };
}

function loadMigrated(
  { portfolio, droppedRuns }: LegacyMigration,
  storage: StoragePort,
  curriculum: CurriculumLessonReader,
): PortfolioLoadResult {
  const prepared = preparePortfolio(portfolio, curriculum);
  if (!prepared.portfolio || !prepared.json || prepared.normalizationStatus === "blocked") {
    return {
      portfolio: prepared.portfolio ?? createPortfolio(curriculum),
      source: "legacy",
      normalizationStatus: prepared.normalizationStatus,
      persistenceStatus: "disabled",
      automaticPersistenceEnabled: false,
      notice: RECOVERY_NOTICE,
    };
  }
  const writeFailure = writeItem(storage, portfolioStorageKey, prepared.json);
  const dropped = droppedRuns > 0
    ? { notice: `${droppedRuns} ${droppedRuns === 1 ? "run" : "runs"} saved by an older version could not be converted and ${droppedRuns === 1 ? "was" : "were"} left out. The older data was left unchanged in this browser until you clear local work.` }
    : undefined;
  return {
    portfolio: prepared.portfolio,
    source: "legacy",
    normalizationStatus: prepared.normalizationStatus,
    persistenceStatus: writeFailure ? "failed" : "saved",
    automaticPersistenceEnabled: true,
    ...writeFailure ?? dropped ?? noticeFor(prepared.normalizationStatus, describeLoss(portfolio, prepared.portfolio)),
  };
}

// shortcut: one backup slot; an earlier copy is replaced only when `portfolio` still holds all of it.
export function backUpStoredPortfolio(
  storage: StoragePort,
  raw: string,
  portfolio: LearningPortfolioV2,
  curriculum: CurriculumLessonReader,
): boolean {
  try {
    const existing = storage.getItem(portfolioBackupStorageKey);
    if (existing === raw) return true;
    if (existing !== null && !isCoveredBy(existing, portfolio, curriculum)) return false;
    storage.setItem(portfolioBackupStorageKey, raw);
    // Read back: an adapter may ignore keys it does not own.
    return storage.getItem(portfolioBackupStorageKey) === raw;
  } catch {
    return false;
  }
}

/** Whether every lesson with work in an earlier copy opens without loss and is still in `portfolio`, equal or continued. */
export function isCoveredBy(raw: string, portfolio: LearningPortfolioV2, curriculum: CurriculumLessonReader): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return false;
  }
  const copy = normalizePortfolio(parsed, curriculum);
  if (!copy) return false;
  return !isLossy(describeLoss(parsed, copy))
    && Object.entries(copy.attempts).every(([key, attempt]) => {
      const current = portfolio.attempts[key];
      return !hasWork(attempt) || current !== undefined && continuesAttempt(current, attempt);
    });
}

function withUnreadableNotice(loaded: PortfolioLoadResult): PortfolioLoadResult {
  return { ...loaded, notice: loaded.notice ? `${UNREADABLE_NOTICE} ${loaded.notice}` : UNREADABLE_NOTICE };
}

/** Undefined when the value was written, otherwise why not. */
function writeItem(storage: StoragePort, key: string, value: string): Readonly<{ notice: string }> | undefined {
  try {
    storage.setItem(key, value);
    return undefined;
  } catch (error) {
    return { notice: writeFailureNotice(error) };
  }
}

function writeFailureNotice(error: unknown): string {
  return error instanceof Error && (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED")
    ? STORAGE_FULL_NOTICE
    : STORAGE_UNAVAILABLE_NOTICE;
}

function readStoredValue(storage: StoragePort, key: string): StoredValue {
  try {
    const raw = storage.getItem(key);
    if (raw === null) return { status: "missing" };
    return utf8ByteLength(raw) > maximumRawPortfolioJsonBytes
      ? { status: "oversized" }
      : { status: "available", raw };
  } catch {
    return { status: "failed" };
  }
}

function unavailableLoad(curriculum: CurriculumLessonReader): PortfolioLoadResult {
  return {
    portfolio: createPortfolio(curriculum),
    source: "empty",
    normalizationStatus: "unchanged",
    persistenceStatus: "unavailable",
    automaticPersistenceEnabled: false,
    notice: STORAGE_UNAVAILABLE_NOTICE,
  };
}

function blockedLoad(curriculum: CurriculumLessonReader, notice = RECOVERY_NOTICE): PortfolioLoadResult {
  return {
    portfolio: createPortfolio(curriculum),
    source: "empty",
    normalizationStatus: "blocked",
    persistenceStatus: "disabled",
    automaticPersistenceEnabled: false,
    notice,
  };
}

function noticeFor(
  normalizationStatus: PortfolioNormalizationStatus,
  loss: PortfolioLoss,
): Readonly<{ notice?: string }> {
  const notices = [
    ...(loss.lessons > 0 ? [DROPPED_WITH_COPY_NOTICE] : []),
    ...(loss.runs > 0 ? [`${loss.runs} saved ${loss.runs === 1 ? "run" : "runs"} could not be opened by this version and ${loss.runs === 1 ? "was" : "were"} left out. A copy of the original data was kept.`] : []),
    ...(loss.details > 0 && loss.lessons + loss.runs === 0 ? ["Some details of the saved data could not be opened by this version and were left out. A copy of the original data was kept."] : []),
    ...(loss.shortenedTexts > 0 || normalizationStatus === "compacted" ? [portfolioNormalizationNotice] : []),
  ];
  return notices.length > 0 ? { notice: notices.join(" ") } : {};
}
