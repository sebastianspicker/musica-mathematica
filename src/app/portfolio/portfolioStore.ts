import type { LessonDefinition } from "../../curriculum/contracts";
import type { CurriculumRegistry } from "../../curriculum/registry";
import { activeAttempt, conflictingLessons, createPortfolio, hasWork, mergeByLesson, selectLesson, updateAttempt } from "../../learning/portfolio/aggregate";
import { applyPortfolioImport, defaultImportSelection, planPortfolioImport, readPortfolioFile, type LessonChange } from "../../learning/portfolio/import";
import { migrateLegacyJson } from "../../learning/portfolio/legacy/migration";
import {
  backUpStoredPortfolio,
  clearPortfolio,
  commitPortfolioImport,
  exportPortfolioJson,
  loadPortfolioDetailed,
  portfolioNormalizationNotice,
  readStoredOriginals,
  savePortfolioDetailed,
  type PortfolioClearResult,
  type PortfolioPersistenceStatus,
} from "../../learning/portfolio/repository";
import { attemptKey, legacyPortfolioStorageKey, maximumRawPortfolioJsonBytes, portfolioStorageKey, type LearningPortfolioV2, type LessonAttemptV2, type StoragePort } from "../../learning/portfolio/schema";
import { utf8ByteLength } from "../../learning/portfolio/compact";
import { isLessonAttemptV2, normalizeLessonAttempt, sameJson } from "../../learning/portfolio/validate";
import type { ImportPreviewView, ImportSide } from "../../ui/workbench/ImportPreview";
import { createDemoPortfolio } from "../demo/demoPortfolio";
import { downloadPortfolioJson, portfolioFilename } from "./download";
import { count, importTexts, issueText, rejectionTexts } from "./importTexts";
import { readImportFile } from "./readImportFile";

export type ClearOutcome = Readonly<{
  persistenceStatus: PortfolioPersistenceStatus;
  enableAutomaticPersistence: boolean;
  /** True when the work on screen must stay because storage still holds it. */
  keepPortfolio: boolean;
  message: string;
}>;

export function clearOutcome(result: PortfolioClearResult, demoMode: boolean): ClearOutcome {
  switch (result) {
    case "cleared": return {
      persistenceStatus: "not-needed", enableAutomaticPersistence: true, keepPortfolio: false,
      message: demoMode ? "Demo data was reset." : "All local learning records were cleared.",
    };
    case "no-storage": return {
      persistenceStatus: "unavailable", enableAutomaticPersistence: false, keepPortfolio: false,
      message: "The work in this tab was cleared. This browser was not saving it.",
    };
    case "failed": return {
      persistenceStatus: "failed", enableAutomaticPersistence: false, keepPortfolio: true,
      message: "The saved work could not be removed. Nothing was changed. You can remove it in the browser's settings for this site.",
    };
  }
}

/** Storage keys of the saved portfolio; on GitHub Pages other project sites share the origin's storage. */
export function isPortfolioStorageKey(key: string | null): boolean {
  return key === null || key === legacyPortfolioStorageKey
    || key.startsWith("musicaMathematica.") && !key.endsWith(".backup");
}

export type PortfolioReload = Readonly<{
  /** Absent when this tab must keep the work it holds. */
  portfolio?: LearningPortfolioV2;
  persistenceStatus: PortfolioPersistenceStatus;
  automaticPersistenceEnabled: boolean;
  notice?: string;
}>;

const OTHER_TAB_UNREADABLE_NOTICE =
  "Another tab saved learning data this tab cannot read. Saving is off here so that data is not overwritten. If you changed anything here, export it first. Then reload the page.";
const UNSAVED_HERE_NOTICE =
  "Another tab changed the saved work. This tab still holds work that is not saved. Export it before you close or reload.";
const VERSION_UNSAVED_NOTICE = "The version in this tab is not saved yet. Export it before you close or reload.";

/** Re-reads storage after another tab wrote it, keeping this tab on its own lesson. */
export function reloadPortfolio(
  storage: StoragePort | undefined,
  curriculum: CurriculumRegistry,
  lesson: LessonDefinition,
): PortfolioReload {
  // Reading only, so tabs running different builds cannot keep rewriting each other's record.
  const readOnly = storage && { getItem: (key: string) => storage.getItem(key), setItem: () => undefined, removeItem: () => undefined };
  const loaded = loadPortfolioDetailed(readOnly, curriculum);
  const cleared = loaded.source === "empty" && loaded.normalizationStatus === "unchanged" && loaded.persistenceStatus === "not-needed";
  if (loaded.incomplete || loaded.source !== "v2" && !cleared) {
    // Storage that is unavailable, unreadable or holds more than this version can open (or a legacy record behind it)
    // must not replace the work this tab holds, and must not be overwritten by it.
    return loaded.persistenceStatus === "unavailable"
      ? { persistenceStatus: loaded.persistenceStatus, automaticPersistenceEnabled: false, notice: loaded.notice }
      : { persistenceStatus: "disabled", automaticPersistenceEnabled: false, notice: OTHER_TAB_UNREADABLE_NOTICE };
  }
  return {
    portfolio: selectLesson(curriculum, loaded.portfolio, lesson.domainId, lesson.id),
    // What another tab stored is already saved; only an empty store is local-only.
    persistenceStatus: loaded.source !== "empty" && loaded.persistenceStatus === "not-needed" ? "saved" : loaded.persistenceStatus,
    automaticPersistenceEnabled: loaded.automaticPersistenceEnabled,
  };
}

/** What the import dialog shows; `closed` when there is none. */
export type ImportState =
  | Readonly<{ status: "closed" | "reading" }>
  | Readonly<{ status: "rejected"; message: string }>
  | (Readonly<{ status: "ready" }> & ImportPreviewView);

type OpenImport = Readonly<{
  incoming: LearningPortfolioV2;
  changes: readonly LessonChange[];
  selected: ReadonlySet<string>;
  /** An older record holds no times. */
  undated: boolean;
}> & Pick<ImportPreviewView, "notes" | "issues" | "message" | "currentDownload">;

export type PortfolioSnapshot = Readonly<{
  lesson: LessonDefinition;
  portfolio: LearningPortfolioV2;
  attempt: LessonAttemptV2;
  /** Raised when something other than the open lesson replaced its attempt, so its controls must start again. */
  generation: number;
  persistenceStatus: PortfolioPersistenceStatus;
  persistenceMessage: string | null;
  /** Which stored texts can be downloaded as they are; `current` and the `older` record only when they could not be opened fully. */
  originals: Readonly<{ current: boolean; backup: boolean; older: boolean }>;
  importState: ImportState;
}>;

export type PortfolioStoreOptions = Readonly<{
  curriculum: CurriculumRegistry;
  storage: StoragePort | undefined;
  demoMode: boolean;
  /** Lesson named by the location, which takes precedence over the saved active lesson. */
  lesson: LessonDefinition | undefined;
  download?: (json: string, filename: string) => void;
}>;

export type PortfolioStore = ReturnType<typeof createPortfolioStore>;

/** Holds the portfolio of one tab, saves each change, and joins what other tabs save; free of React and browser globals. */
export function createPortfolioStore({ curriculum, storage, demoMode, lesson: routedLesson, download = downloadPortfolioJson }: PortfolioStoreOptions) {
  const listeners = new Set<() => void>();
  const loaded = loadPortfolioDetailed(storage, curriculum);
  const firstLesson = routedLesson
    ?? curriculum.lessonById(loaded.portfolio.active.labId, loaded.portfolio.active.lessonId)
    ?? curriculum.defaultLesson;
  const firstPortfolio = selectLesson(curriculum, loaded.portfolio, firstLesson.domainId, firstLesson.id);

  let savingEnabled = loaded.automaticPersistenceEnabled;
  /** The portfolio last read from or written to storage; any other object holds unsaved work. */
  let savedPortfolio = loaded.portfolio;
  /** The stored text this tab last read or wrote; a different one was written by another tab. */
  let knownRaw = readRaw();
  let snapshot: PortfolioSnapshot = {
    lesson: firstLesson,
    portfolio: firstPortfolio,
    attempt: activeAttempt(curriculum, firstPortfolio),
    generation: 0,
    persistenceStatus: loaded.persistenceStatus,
    persistenceMessage: loaded.notice ?? null,
    originals: originalsFor(loaded),
    importState: { status: "closed" },
  };
  let openImport: OpenImport | undefined;
  /** When the message stops being true: once saving works again, or once another lesson is open. */
  let messageEnds: "saving" | "lesson" | undefined = isStorageTrouble(loaded.persistenceStatus) ? "saving" : undefined;
  /** Raised by each choice and by closing, so a file read late cannot replace a newer choice. */
  let importRequest = 0;
  if (savingEnabled && (loaded.persistenceStatus !== "saved" || firstPortfolio !== loaded.portfolio)) save();

  function readRaw(): string | null | undefined {
    try {
      return storage?.getItem(portfolioStorageKey) ?? null;
    } catch {
      return undefined;
    }
  }

  function originalsFor(state: Pick<PortfolioReload, "persistenceStatus" | "automaticPersistenceEnabled">): PortfolioSnapshot["originals"] {
    const stored = readStoredOriginals(storage);
    // Loading turns saving off only for stored data it could not open or copy, or for missing storage.
    const blocked = !state.automaticPersistenceEnabled && state.persistenceStatus === "disabled";
    const migrated = stored.older === null ? undefined : migrateLegacyJson(stored.older, curriculum, new Date().toISOString());
    const current = blocked && stored.current !== null;
    return {
      current,
      backup: stored.backup !== null,
      older: stored.older !== null && migrated?.droppedRuns !== 0 && !(current && stored.current === stored.older),
    };
  }

  function update(change: Partial<PortfolioSnapshot>): void {
    const next = { ...snapshot, ...change };
    snapshot = change.portfolio && change.portfolio !== snapshot.portfolio
      ? { ...next, attempt: activeAttempt(curriculum, change.portfolio) }
      : next;
  }

  function say(persistenceMessage: string | null, ends?: "saving" | "lesson"): void {
    update({ persistenceMessage });
    messageEnds = persistenceMessage === null ? undefined : ends;
  }

  function endMessage(reason: "saving" | "lesson"): void {
    if (messageEnds === reason) say(null);
  }

  /** Takes over a portfolio from outside the open lesson. */
  function replacePortfolio(portfolio: LearningPortfolioV2, change: Partial<PortfolioSnapshot> = {}): void {
    const { stage, trials } = snapshot.attempt;
    update({ ...change, portfolio });
    if (snapshot.attempt.stage !== stage || !sameJson(snapshot.attempt.trials, trials)) {
      update({ generation: snapshot.generation + 1 });
    }
  }

  function notify(): void {
    for (const listener of listeners) listener();
  }

  /** Joins what storage holds now with the work of this tab that was never saved; anything but "joined" has its own message. */
  function takeStored(): "joined" | "conflict" | "blocked" {
    knownRaw = readRaw();
    const reloaded = reloadPortfolio(storage, curriculum, snapshot.lesson);
    savingEnabled = reloaded.automaticPersistenceEnabled;
    const originals = originalsFor(reloaded);
    if (!reloaded.portfolio) {
      update({ persistenceStatus: reloaded.persistenceStatus, originals });
      if (reloaded.notice) say(reloaded.notice, "saving");
      return "blocked";
    }
    const conflicts = conflictingLessons(savedPortfolio, snapshot.portfolio, reloaded.portfolio);
    const merged = mergeByLesson(savedPortfolio, snapshot.portfolio, reloaded.portfolio);
    const unsaved = !sameJson(merged.attempts, reloaded.portfolio.attempts);
    // Saving will replace the other version of these lessons, so a copy comes first. An earlier copy may only make room
    // when the stored record holds all of it; what is in this tab alone can still be lost.
    const copied = conflicts.length === 0 || Boolean(storage && knownRaw && backUpStoredPortfolio(storage, knownRaw, reloaded.portfolio, curriculum));
    const holdsWork = (portfolio: LearningPortfolioV2, key: string): boolean => {
      const attempt = portfolio.attempts[key];
      return attempt !== undefined && hasWork(attempt);
    };
    const before = { saved: savedPortfolio, mine: snapshot.portfolio };
    const notRestarted = Object.keys(merged.attempts).filter((key) => holdsWork(before.saved, key) && !holdsWork(before.mine, key) && holdsWork(merged, key));
    const removed = Object.keys(reloaded.portfolio.attempts).length > 0
      ? Object.keys(before.mine.attempts).filter((key) => holdsWork(before.mine, key) && !merged.attempts[key])
      : [];
    if (!copied) savingEnabled = false;
    // Without a copy the conflict stays open, so these lessons still count as changed on both sides next time.
    savedPortfolio = copied ? reloaded.portfolio : withAttemptsOf(savedPortfolio, reloaded.portfolio, conflicts);
    replacePortfolio(unsaved ? merged : reloaded.portfolio, {
      originals: conflicts.length > 0 && copied ? { ...originals, backup: true } : originals,
      ...(!copied ? { persistenceStatus: "disabled" as const } : { persistenceStatus: unsaved && savingEnabled ? "failed" as const : reloaded.persistenceStatus }),
    });
    replanImport();
    if (conflicts.length > 0) {
      say(conflictNotice(titlesOf(reloaded.portfolio, conflicts), copied), copied ? undefined : "saving");
      return "conflict";
    }
    if (!unsaved && savingEnabled) endMessage("saving");
    if (removed.length > 0) say(`Another tab removed ${titlesOf(before.mine, removed)} from the saved work.${originals.backup ? " The kept copy under My learning may still hold it." : ""}`);
    if (notRestarted.length > 0) say(`Another tab had gone on with ${titlesOf(merged, notRestarted)}, so it was not restarted.`, "lesson");
    return "joined";
  }

  function save(): void {
    if (!savingEnabled) return;
    const raw = readRaw();
    // Another tab may have written without this tab hearing of it yet.
    if (raw !== undefined && raw !== knownRaw) {
      takeStored();
      if (!savingEnabled) return;
    }
    const saved = savePortfolioDetailed(snapshot.portfolio, storage, curriculum);
    update({ persistenceStatus: saved.persistenceStatus });
    if (saved.persistenceStatus === "saved") endMessage("saving");
    if (saved.notice) say(saved.notice, saved.persistenceStatus === "saved" ? undefined : "saving");
    if (saved.persistenceStatus !== "saved" || !saved.portfolio) return;
    knownRaw = saved.json;
    if (saved.normalizationStatus !== "unchanged") update({ portfolio: saved.portfolio });
    savedPortfolio = snapshot.portfolio;
  }

  function lessonTitle(labId: string, lessonId: string): string {
    return curriculum.lessonById(labId, lessonId)?.title ?? lessonId;
  }

  function titlesOf(portfolio: LearningPortfolioV2, keys: readonly string[]): string {
    return keys.flatMap((key) => {
      const attempt = portfolio.attempts[key];
      return attempt ? [lessonTitle(attempt.labId, attempt.lessonId)] : [];
    }).join(" and ");
  }

  function showImport(next: OpenImport): void {
    openImport = next;
    const inFile = new Set(next.changes.map(({ key }) => key));
    update({ importState: {
      status: "ready",
      rows: next.changes.map(({ key, kind, incoming, current }) => ({
        key, kind,
        title: lessonTitle(incoming.labId, incoming.lessonId),
        selected: next.selected.has(key),
        incoming: importSide(incoming, next.undated),
        ...(current ? { current: importSide(current) } : {}),
      })),
      notes: next.notes,
      issues: next.issues,
      otherLessons: Object.entries(snapshot.portfolio.attempts).filter(([key, attempt]) => hasWork(attempt) && !inFile.has(key)).length,
      message: next.message,
      currentDownload: next.currentDownload,
    } });
  }

  function closeImport(importState: ImportState = { status: "closed" }): void {
    importRequest += 1;
    openImport = undefined;
    update({ importState });
  }

  function planImport(incoming: LearningPortfolioV2, undated: boolean): readonly LessonChange[] {
    return planPortfolioImport(snapshot.portfolio, incoming, demoMode ? createDemoPortfolio(curriculum) : undefined, undated);
  }

  /** Compares the open file again with the work here; a choice stands only while its row is the same. */
  function replanImport(): void {
    if (!openImport) return;
    const { incoming, selected, undated } = openImport;
    const before = new Map(openImport.changes.map((change) => [change.key, change]));
    const changes = planImport(incoming, undated);
    const isSame = ({ key, kind, current }: LessonChange): boolean =>
      before.get(key)?.kind === kind && sameJson(before.get(key)?.current, current);
    if (changes.every(isSame)) return;
    const defaults = defaultImportSelection(changes);
    const keys = changes.filter((change) => (isSame(change) ? selected : defaults).has(change.key)).map(({ key }) => key);
    showImport({ ...openImport, changes, selected: new Set(keys), currentDownload: "not-needed", message: importTexts.listChanged });
  }

  function openImportText(raw: string, unreadable?: string): void {
    const file = readPortfolioFile(raw, curriculum, new Date().toISOString());
    if (file.status === "rejected") {
      closeImport({ status: "rejected", message: unreadable ?? rejectionTexts[file.reason] });
      return;
    }
    const undated = file.source === "v1";
    const changes = planImport(file.portfolio, undated);
    const [first] = changes;
    showImport({
      incoming: file.portfolio,
      undated,
      changes,
      selected: defaultImportSelection(changes),
      notes: [
        ...(demoMode ? [importTexts.demo] : []),
        ...(undated && first ? [importTexts.oldRecord(lessonTitle(first.incoming.labId, first.incoming.lessonId))] : []),
      ],
      issues: file.issues.map((issue) => issueText(issue, lessonTitle)),
      message: file.issues.length === 0 && changes.every(({ kind }) => kind === "same") ? importTexts.allHere : null,
      currentDownload: "not-needed",
    });
  }

  return {
    getSnapshot: (): PortfolioSnapshot => snapshot,

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    selectLesson(lesson: LessonDefinition): void {
      const portfolio = selectLesson(curriculum, snapshot.portfolio, lesson.domainId, lesson.id);
      const hadMessage = messageEnds === "lesson";
      endMessage("lesson");
      if (lesson === snapshot.lesson && portfolio === snapshot.portfolio) {
        if (hadMessage) notify();
        return;
      }
      update({ lesson, portfolio });
      save();
      notify();
    },

    replaceAttempt(attempt: LessonAttemptV2): void {
      const normalized = normalizeLessonAttempt(attempt, curriculum);
      if (!normalized || attempt === snapshot.attempt) return;
      update({ portfolio: updateAttempt(curriculum, snapshot.portfolio, normalized) });
      if (!isLessonAttemptV2(attempt, curriculum)) say(portfolioNormalizationNotice);
      save();
      notify();
    },

    /** Another tab changed storage; `key` is the changed key, or null when everything was removed. */
    onStorageEvent(key: string | null): void {
      if (!isPortfolioStorageKey(key)) return;
      // Another key, or a record this tab has already dealt with.
      if (readRaw() === knownRaw) return;
      const outcome = takeStored();
      if (savingEnabled && !sameJson(snapshot.portfolio.attempts, savedPortfolio.attempts)) {
        say(outcome === "conflict" ? `${snapshot.persistenceMessage} ${VERSION_UNSAVED_NOTICE}` : UNSAVED_HERE_NOTICE, "saving");
      }
      notify();
    },

    /** False when nothing could be removed; the message then says so. */
    clearAll(): boolean {
      const outcome = clearOutcome(clearPortfolio(storage), demoMode);
      if (outcome.keepPortfolio) {
        update({ persistenceStatus: outcome.persistenceStatus });
        say(outcome.message);
        notify();
        return false;
      }
      closeImport();
      const { lesson } = snapshot;
      const reset = demoMode ? loadPortfolioDetailed(storage, curriculum).portfolio : createPortfolio(curriculum);
      update({
        portfolio: selectLesson(curriculum, reset, lesson.domainId, lesson.id),
        generation: snapshot.generation + 1,
        persistenceStatus: outcome.persistenceStatus,
        originals: { current: false, backup: false, older: false },
      });
      say(outcome.message, "lesson");
      savedPortfolio = snapshot.portfolio;
      knownRaw = readRaw();
      savingEnabled = outcome.enableAutomaticPersistence;
      notify();
      return true;
    },

    exportPortfolio(): void {
      const exported = exportPortfolioJson(snapshot.portfolio, curriculum);
      if (exported && exported.lessons > 0) download(exported.json, portfolioFilename(new Date(), demoMode));
      say(exportMessage(exported, snapshot.originals.current));
      notify();
    },

    downloadOriginal(which: "current" | "backup" | "older"): void {
      const raw = readStoredOriginals(storage)[which];
      if (raw === null) return;
      download(raw, portfolioFilename(new Date(), demoMode, ({ current: "original", backup: "copy", older: "older" } as const)[which]));
    },

    /** Reads a chosen file and opens the list of its lessons; a later choice wins. */
    async chooseImportFile(file: Pick<File, "size" | "text">): Promise<void> {
      closeImport({ status: "reading" });
      const request = importRequest;
      notify();
      const text = await readImportFile(file);
      if (request !== importRequest) return;
      if (text.status === "read") openImportText(text.raw);
      else closeImport({ status: "rejected", message: rejectionTexts[text.status] });
      notify();
    },

    /** Opens the same list for the copy kept in this browser. */
    openBackup(): void {
      closeImport();
      const { backup } = readStoredOriginals(storage);
      if (backup === null) closeImport({ status: "rejected", message: importTexts.noCopy });
      else openImportText(backup, importTexts.copyUnreadable);
      notify();
    },

    toggleImportLesson(key: string): void {
      if (!openImport?.changes.some((change) => change.key === key && change.kind !== "same")) return;
      const selected = new Set(openImport.selected);
      if (!selected.delete(key)) selected.add(key);
      showImport({ ...openImport, selected, message: null });
      notify();
    },

    downloadCurrentForImport(): void {
      const exported = exportPortfolioJson(snapshot.portfolio, curriculum);
      if (!openImport || !exported) return;
      download(exported.json, portfolioFilename(new Date(), demoMode));
      showImport({ ...openImport, currentDownload: "started" });
      notify();
    },

    /** The learner says whether the downloaded file is there; the app cannot check it. */
    setImportFileKept(kept: boolean): void {
      if (!openImport || openImport.currentDownload === "not-needed" || openImport.currentDownload === "needed") return;
      showImport({ ...openImport, currentDownload: kept ? "confirmed" : "started" });
      notify();
    },

    cancelImport(): void {
      closeImport();
      notify();
    },

    /** Takes over the selected lessons. False while the dialog must stay open; it then says why. */
    confirmImport(): boolean {
      const listed = openImport;
      if (!listed || listed.selected.size === 0) return false;
      const raw = readRaw();
      const outcome = savingEnabled && raw !== undefined && raw !== knownRaw ? takeStored() : "joined";
      // Said again after the import, whose own message would replace it.
      const alsoSay = outcome === "joined" ? "" : `${snapshot.persistenceMessage} `;
      replanImport();
      if (openImport !== listed) {
        notify();
        return false;
      }

      const { selected, incoming } = listed;
      const stayOpen = (change: Partial<OpenImport>): false => {
        showImport({ ...listed, ...change });
        notify();
        return false;
      };
      const replaced = listed.changes.filter(({ key, kind }) => kind === "conflict" && selected.has(key)).length;
      const currentWasDownloaded = listed.currentDownload === "confirmed";
      const askForDownload = () => stayOpen({
        currentDownload: listed.currentDownload === "not-needed" ? "needed" : listed.currentDownload,
        message: importTexts.copyNeeded(replaced),
      });
      const next = applyPortfolioImport(snapshot.portfolio, incoming, selected, curriculum);

      let change: Partial<PortfolioSnapshot>;
      let message: string;
      if (savingEnabled && storage) {
        const result = commitPortfolioImport(storage, { current: snapshot.portfolio, next, replacesWork: replaced > 0, currentWasDownloaded }, curriculum);
        if (result.status === "copy-needed") return askForDownload();
        if (result.status !== "saved") return stayOpen({ message: importTexts[result.status] });
        knownRaw = result.json;
        savedPortfolio = result.portfolio;
        message = importTexts.imported(selected.size, result.copy === "kept");
        change = {
          portfolio: result.portfolio,
          persistenceStatus: "saved",
          originals: { ...snapshot.originals, backup: snapshot.originals.backup || result.copy === "kept" },
        };
      } else {
        if (replaced > 0 && !currentWasDownloaded) return askForDownload();
        message = snapshot.originals.current ? importTexts.importedWhileBlocked : importTexts.importedWithoutStorage;
        change = { portfolio: next };
      }
      const { active } = snapshot.portfolio;
      update({ ...change, generation: snapshot.generation + (selected.has(attemptKey(active.labId, active.lessonId)) ? 1 : 0) });
      say(`${alsoSay}${message}`);
      closeImport();
      notify();
      return true;
    },

    /** Shows a message about the open lesson; it goes away with the lesson. */
    setMessage(message: string | null): void {
      say(message, "lesson");
      notify();
    },
  };
}

function exportMessage(exported: ReturnType<typeof exportPortfolioJson>, originalNotOpened: boolean): string {
  if (!exported) return "The portfolio could not be exported.";
  if (exported.lessons === 0) {
    return originalNotOpened
      ? "There is nothing to export here. Download the original data instead."
      : "There is nothing to export yet.";
  }
  return [
    `Exported ${count(exported.lessons, "lesson")} with ${count(exported.runs, "run")}.`,
    ...(utf8ByteLength(exported.json) > maximumRawPortfolioJsonBytes ? ["This file is too large to be imported again."] : []),
    ...(originalNotOpened ? ["Work that could not be opened is not in this file. Download the original data as well."] : []),
  ].join(" ");
}

function importSide({ stage, trials, updatedAt }: LessonAttemptV2, undated = false): ImportSide {
  return { stage, runs: trials.length, ...(undated ? {} : { updatedAt }) };
}

function isStorageTrouble(status: PortfolioPersistenceStatus): boolean {
  return status === "failed" || status === "unavailable" || status === "disabled";
}

/** `portfolio` with the listed lessons as they are in `source`. */
function withAttemptsOf(source: LearningPortfolioV2, portfolio: LearningPortfolioV2, keys: readonly string[]): LearningPortfolioV2 {
  const others = Object.entries(portfolio.attempts).filter(([key]) => !keys.includes(key));
  const taken = Object.entries(source.attempts).filter(([key]) => keys.includes(key));
  return { ...portfolio, attempts: Object.fromEntries([...others, ...taken]) };
}

function conflictNotice(titles: string, copied: boolean): string {
  const what = `Another tab also changed ${titles}.`;
  return copied
    ? `${what} The version in this tab stays. The other one was kept as a copy in this browser until you clear local work; you find it under My learning.`
    : `${what} No copy of that version could be kept, so saving is off here and nothing is overwritten. Export this tab's work, then reload the page.`;
}
