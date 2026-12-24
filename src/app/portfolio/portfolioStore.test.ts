import { describe, expect, it, vi } from "vitest";
import { curriculumRegistry } from "../../curriculum/catalog";
import { defaultFactorsFor, type LessonDefinition } from "../../curriculum/contracts";
import { activeAttempt, advanceAttempt, createAttemptV2, createPortfolio, createTrialSnapshot, nextRunIndex, recordTrial, selectLesson, setAttemptPrediction, updateAttempt } from "../../learning/portfolio/aggregate";
import { savePortfolioDetailed } from "../../learning/portfolio/repository";
import { attemptKey, type LearningPortfolioV2, type LessonAttemptV2, type StoragePort } from "../../learning/portfolio/schema";
import { createDemoStorage } from "../demo/demoStorage";
import { clearOutcome, createPortfolioStore, isPortfolioStorageKey, reloadPortfolio, type PortfolioStore } from "./portfolioStore";

describe("clearOutcome", () => {
  it.each([
    ["cleared", false, { persistenceStatus: "not-needed", enableAutomaticPersistence: true, keepPortfolio: false, message: "All local learning records were cleared." }],
    ["cleared", true, { persistenceStatus: "not-needed", enableAutomaticPersistence: true, keepPortfolio: false, message: "Demo data was reset." }],
    ["no-storage", false, { persistenceStatus: "unavailable", enableAutomaticPersistence: false, keepPortfolio: false, message: "The work in this tab was cleared. This browser was not saving it." }],
    ["failed", false, { persistenceStatus: "failed", enableAutomaticPersistence: false, keepPortfolio: true, message: "The saved work could not be removed. Nothing was changed. You can remove it in the browser's settings for this site." }],
  ] as const)("%s (demo=%s)", (result, demoMode, expected) => {
    expect(clearOutcome(result, demoMode)).toEqual(expected);
  });
});

describe("reloadPortfolio", () => {
  const curriculum = curriculumRegistry;
  const [lessonX, lessonY] = curriculum.catalog.flatMap((domain) => domain.lessons);
  const withPrediction = (portfolio: LearningPortfolioV2, text: string): LearningPortfolioV2 =>
    updateAttempt(curriculum, portfolio, setAttemptPrediction(activeAttempt(curriculum, portfolio), text));

  it("lets a second tab pick up the first tab's save so both lessons survive", () => {
    const { storage, values, setCalls } = countingStorage();
    const tabA = withPrediction(selectLesson(curriculum, createPortfolio(curriculum), lessonX.domainId, lessonX.id), "Tab A");
    savePortfolioDetailed(tabA, storage, curriculum);
    const callsBeforeReload = setCalls();

    const tabB = reloadPortfolio(storage, curriculum, lessonY);
    expect(setCalls()).toBe(callsBeforeReload);
    expect(tabB.persistenceStatus).toBe("saved");
    expect(tabB.portfolio?.active).toEqual({ labId: lessonY.domainId, lessonId: lessonY.id });
    savePortfolioDetailed(withPrediction(tabB.portfolio!, "Tab B"), storage, curriculum);

    const reopened = reloadPortfolio(storage, curriculum, lessonX).portfolio!;
    expect(values.size).toBe(1);
    expect(reopened.attempts[attemptKey(lessonX.domainId, lessonX.id)]?.prediction).toBe("Tab A");
    expect(reopened.attempts[attemptKey(lessonY.domainId, lessonY.id)]?.prediction).toBe("Tab B");
  });

  it("never rewrites the record while reloading, even when another build stored a different normalized copy", () => {
    const { storage, values, writtenKeys } = countingStorage();
    // Pretty-printed JSON is valid but not this build's canonical form, so a writing load would rewrite it.
    const raw = JSON.stringify(withPrediction(createPortfolio(curriculum), "Stored elsewhere"), null, 2);
    values.set("musicaMathematica.learning.v2", raw);

    expect(reloadPortfolio(storage, curriculum, lessonX).portfolio).toBeDefined();
    expect(values.get("musicaMathematica.learning.v2")).toBe(raw);
    expect(writtenKeys).toEqual([]);
  });

  it("neither takes over nor touches a record from a newer build", () => {
    const { storage, values, writtenKeys } = countingStorage();
    const portfolio = withPrediction(createPortfolio(curriculum), "Kept");
    const later = { ...activeAttempt(curriculum, portfolio), lessonId: "added-later" };
    const raw = JSON.stringify({ ...portfolio, attempts: { ...portfolio.attempts, [attemptKey(later.labId, "added-later")]: later } });
    values.set("musicaMathematica.learning.v2", raw);

    expect(reloadPortfolio(storage, curriculum, lessonX)).toMatchObject({ persistenceStatus: "disabled", automaticPersistenceEnabled: false });
    expect(reloadPortfolio(storage, curriculum, lessonX).portfolio).toBeUndefined();
    expect(writtenKeys).toEqual([]);
  });

  it("keeps this tab's work and stops saving when another tab stored data it cannot read", () => {
    const { storage, values, writtenKeys } = countingStorage();
    values.set("musicaMathematica.learning.v2", "{");

    const reloaded = reloadPortfolio(storage, curriculum, lessonX);
    expect(reloaded.portfolio).toBeUndefined();
    expect(reloaded).toMatchObject({ automaticPersistenceEnabled: false, persistenceStatus: "disabled" });
    expect(writtenKeys).toEqual([]);
    expect(values.get("musicaMathematica.learning.v2")).toBe("{");
  });

  it("follows another tab's clear", () => {
    const { storage } = countingStorage();
    expect(reloadPortfolio(storage, curriculum, lessonY)).toMatchObject({
      portfolio: { active: { labId: lessonY.domainId, lessonId: lessonY.id } },
      automaticPersistenceEnabled: true,
    });
  });

  it("reacts only to keys this app writes", () => {
    expect([null, "musicaMathematica.learning.v2", "musicaMathematica.demo.learning.v2", "ensembleCouplingLab.learning.v1"].every(isPortfolioStorageKey)).toBe(true);
    expect(isPortfolioStorageKey("another-project.settings")).toBe(false);
    expect(isPortfolioStorageKey("musicaMathematica.learning.v2.backup")).toBe(false);
    expect(isPortfolioStorageKey("musicaMathematica.demo.learning.v2.backup")).toBe(false);
  });
});

describe("portfolio store", () => {
  const curriculum = curriculumRegistry;
  const key = "musicaMathematica.learning.v2";
  const [lessonX, lessonY] = curriculum.catalog.flatMap((domain) => domain.lessons) as [LessonDefinition, LessonDefinition];
  const keyOf = (lesson: LessonDefinition) => attemptKey(lesson.domainId, lesson.id);
  const full = Object.assign(new Error("full"), { name: "QuotaExceededError" });

  function tab(browser: ReturnType<typeof countingStorage>, lesson: LessonDefinition | undefined, demoMode = false) {
    const files: [string, string][] = [];
    let refused: Error | undefined;
    const storage: StoragePort = {
      ...browser.storage,
      setItem: (name, value) => { if (refused) throw refused; browser.storage.setItem(name, value); },
    };
    const store = createPortfolioStore({ curriculum, storage, demoMode, lesson, download: (json, name) => { files.push([json, name]); } });
    return {
      store, files,
      refuse: (error: Error | undefined) => { refused = error; },
      predict: (text: string) => { store.replaceAttempt(setAttemptPrediction(store.getSnapshot().attempt, text)); },
      record: () => {
        const { attempt, lesson: open } = store.getSnapshot();
        const factors = defaultFactorsFor(open);
        store.replaceAttempt(recordTrial(curriculum, advanceAttempt(attempt, "experiment"), createTrialSnapshot({
          lesson: open, runIndex: nextRunIndex(attempt.trials), factors, evaluation: curriculum.evaluatorFor(open.domainId, open.id)(factors), note: "", recordedAt: "2026-08-28T10:00:00.000Z",
        })));
      },
    };
  }
  const storedAttempts = (browser: ReturnType<typeof countingStorage>) => (JSON.parse(browser.values.get(key) ?? "{}") as LearningPortfolioV2).attempts;

  it("saves once per change and tells its listeners", () => {
    const browser = countingStorage();
    const { store, predict } = tab(browser, lessonX);
    expect(store.getSnapshot()).toMatchObject({ persistenceStatus: "saved", generation: 0, originals: { current: false, backup: false } });
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    const before = browser.setCalls();
    predict("The period halves.");
    expect(browser.setCalls()).toBe(before + 1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(storedAttempts(browser)[keyOf(lessonX)]?.prediction).toBe("The period halves.");
    unsubscribe();
    store.setMessage("x");
    store.replaceAttempt(store.getSnapshot().attempt);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(browser.setCalls()).toBe(before + 1);
  });

  it("stores no attempt for a lesson that was only opened", () => {
    const browser = countingStorage();
    const { store } = tab(browser, lessonX);
    store.selectLesson(lessonY);
    expect(store.getSnapshot()).toMatchObject({ lesson: lessonY, attempt: { lessonId: lessonY.id, stage: "orient" } });
    expect(storedAttempts(browser)).toEqual({});
  });

  it("follows another tab without writing, and restarts the lesson only when its stage or runs changed", () => {
    const browser = countingStorage();
    const a = tab(browser, lessonX);
    const b = tab(browser, lessonY);
    b.predict("Other lesson.");
    const before = browser.setCalls();
    a.store.onStorageEvent(key);
    expect(a.store.getSnapshot()).toMatchObject({ lesson: lessonX, generation: 0, persistenceStatus: "saved" });
    expect(a.store.getSnapshot().portfolio.attempts[keyOf(lessonY)]?.prediction).toBe("Other lesson.");
    expect(browser.setCalls()).toBe(before);

    const c = tab(browser, lessonY);
    c.record();
    b.store.onStorageEvent(key);
    expect(b.store.getSnapshot().generation).toBe(1);
    expect(b.store.getSnapshot().attempt.trials).toHaveLength(1);
    b.store.onStorageEvent("another-project.settings");
    b.store.onStorageEvent(key);
    expect(b.store.getSnapshot().generation).toBe(1);
  });

  it("keeps work it could not save when another tab saves", () => {
    const browser = countingStorage();
    const a = tab(browser, lessonX);
    const b = tab(browser, lessonY);
    a.refuse(full);
    a.predict("Not saved.");
    a.record();
    expect(a.store.getSnapshot()).toMatchObject({ persistenceStatus: "failed", persistenceMessage: expect.stringContaining("is full") });

    b.predict("Saved.");
    a.store.onStorageEvent(key);
    const snapshot = a.store.getSnapshot();
    expect(snapshot.attempt).toMatchObject({ prediction: "Not saved.", stage: "experiment", trials: [{ id: "Run A" }] });
    expect(snapshot.portfolio.attempts[keyOf(lessonY)]?.prediction).toBe("Saved.");
    expect(snapshot).toMatchObject({ persistenceStatus: "failed", generation: 0, persistenceMessage: "Another tab changed the saved work. This tab still holds work that is not saved. Export it before you close or reload." });

    a.refuse(undefined);
    a.record();
    expect(a.store.getSnapshot().persistenceStatus).toBe("saved");
    expect(Object.keys(storedAttempts(browser)).sort()).toEqual([keyOf(lessonX), keyOf(lessonY)].sort());
  });

  it("keeps work it could not save when another tab clears", () => {
    const browser = countingStorage();
    const a = tab(browser, lessonX);
    const b = tab(browser, lessonY);
    b.predict("Saved.");
    a.store.onStorageEvent(key);
    a.refuse(full);
    a.predict("Not saved.");
    b.store.clearAll();
    a.store.onStorageEvent(null);
    expect(Object.keys(a.store.getSnapshot().portfolio.attempts)).toEqual([keyOf(lessonX)]);
    expect(a.store.getSnapshot().persistenceMessage).toContain("still holds work that is not saved");
  });

  it("joins the stored lessons before saving when it missed another tab's save", () => {
    const browser = countingStorage();
    const a = tab(browser, lessonX);
    const b = tab(browser, lessonY);
    a.predict("Tab A");
    b.predict("Tab B");
    expect(storedAttempts(browser)).toMatchObject({ [keyOf(lessonX)]: { prediction: "Tab A" }, [keyOf(lessonY)]: { prediction: "Tab B" } });
  });

  it("keeps a copy and says so when two tabs changed the same lesson", () => {
    const browser = countingStorage();
    const a = tab(browser, lessonX);
    a.predict("The period halves.");
    a.record();
    const b = tab(browser, lessonX);
    b.record(); b.record(); b.record();
    const theirs = browser.values.get(key);
    const { attempt } = a.store.getSnapshot();
    a.store.replaceAttempt({ ...attempt, trials: [...attempt.trials, { ...attempt.trials[0]!, id: "Run B", note: "Here." }] });

    expect(a.store.getSnapshot()).toMatchObject({
      persistenceStatus: "saved", originals: { backup: true },
      persistenceMessage: `Another tab also changed ${lessonX.title}. The version in this tab stays. The other one was kept as a copy in this browser until you clear local work; you find it under My learning.`,
    });
    expect(browser.values.get(`${key}.backup`)).toBe(theirs);
    expect(storedAttempts(browser)[keyOf(lessonX)]?.trials).toMatchObject([{ id: "Run A" }, { note: "Here." }]);
  });

  it("takes the longer record when the other tab went on from the same runs", () => {
    const browser = countingStorage();
    const a = tab(browser, lessonX);
    a.predict("The period halves.");
    const b = tab(browser, lessonX);
    a.refuse(full);
    a.record();
    b.record(); b.record(); b.record();
    a.store.onStorageEvent(key);
    a.refuse(undefined);
    a.store.selectLesson(lessonY);
    expect(storedAttempts(browser)[keyOf(lessonX)]?.trials).toHaveLength(3);
    expect(browser.values.has(`${key}.backup`)).toBe(false);
    expect(a.store.getSnapshot()).toMatchObject({ persistenceStatus: "saved", persistenceMessage: null });
  });

  it("does not give up an earlier copy for work that only this tab holds", () => {
    const browser = countingStorage();
    const a = tab(browser, lessonX);
    a.predict("First.");
    const first = browser.values.get(key)!;
    browser.values.set(`${key}.backup`, first);
    const b = tab(browser, lessonX);
    b.store.replaceAttempt(createAttemptV2(curriculum, lessonX.domainId, lessonX.id));
    b.predict("Second.");
    a.record();
    expect(browser.values.get(`${key}.backup`)).toBe(first);
    expect(a.store.getSnapshot()).toMatchObject({ persistenceStatus: "disabled", persistenceMessage: expect.stringContaining("nothing is overwritten") });
    expect(a.store.getSnapshot().attempt.prediction).toBe("First.");
  });

  it("says that this tab's version of a conflict is not saved yet", () => {
    const browser = countingStorage();
    const a = tab(browser, lessonX);
    const b = tab(browser, lessonX);
    a.refuse(full);
    a.predict("Mine.");
    b.predict("Theirs.");
    a.refuse(undefined);
    a.store.onStorageEvent(key);
    expect(a.store.getSnapshot()).toMatchObject({ persistenceStatus: "failed", originals: { backup: true } });
    expect(a.store.getSnapshot().persistenceMessage).toMatch(/kept as a copy.*The version in this tab is not saved yet\. Export it/);
    a.record();
    expect(a.store.getSnapshot()).toMatchObject({ persistenceStatus: "saved", persistenceMessage: null });
  });

  it("names a lesson that another tab removed, and one that could not be restarted", () => {
    const browser = countingStorage();
    const a = tab(browser, lessonX);
    a.predict("Mine.");
    const b = tab(browser, lessonY);
    b.predict("Other.");
    const { attempts, ...rest } = JSON.parse(browser.values.get(key)!) as LearningPortfolioV2;
    a.store.onStorageEvent(key);
    browser.values.set(key, JSON.stringify({ ...rest, attempts: { [keyOf(lessonY)]: attempts[keyOf(lessonY)] } }));
    a.store.onStorageEvent(key);
    expect(a.store.getSnapshot().persistenceMessage).toBe(`Another tab removed ${lessonX.title} from the saved work.`);

    const c = tab(browser, lessonY);
    c.record();
    b.store.replaceAttempt(createAttemptV2(curriculum, lessonY.domainId, lessonY.id));
    expect(b.store.getSnapshot()).toMatchObject({ attempt: { prediction: "Other.", trials: [{ id: "Run A" }] }, persistenceMessage: `Another tab had gone on with ${lessonY.title}, so it was not restarted.` });
  });

  it("keeps its message when an event brings nothing new", () => {
    const browser = countingStorage();
    browser.values.set(`${key}.backup`, "{");
    browser.values.set(key, JSON.stringify({ version: 2, active: {}, attempts: { later: { labId: "x", lessonId: "added-later" } } }));
    const { store } = tab(browser, lessonX);
    const before = store.getSnapshot();
    expect(before.persistenceMessage).toContain("Download the original data first");
    store.onStorageEvent("musicaMathematica.demo.learning.v2");
    expect(store.getSnapshot()).toBe(before);
  });

  it("stops saving when two tabs changed the same lesson and no copy can be kept", () => {
    const browser = countingStorage();
    browser.values.set(`${key}.backup`, "earlier copy");
    const a = tab(browser, lessonX);
    const b = tab(browser, lessonX);
    b.predict("Theirs.");
    const theirs = browser.values.get(key);
    a.predict("Mine.");
    for (const step of [() => undefined, () => { a.store.onStorageEvent(key); }, () => { a.store.selectLesson(lessonY); }]) {
      step();
      expect(browser.values.get(key)).toBe(theirs);
      expect(a.store.getSnapshot()).toMatchObject({ persistenceStatus: "disabled", persistenceMessage: expect.stringContaining("nothing is overwritten") });
      expect(a.store.getSnapshot().portfolio.attempts[keyOf(lessonX)]?.prediction).toBe("Mine.");
    }
    b.store.clearAll();
    a.store.onStorageEvent(null);
    a.predict("Another lesson.");
    expect(a.store.getSnapshot()).toMatchObject({ persistenceStatus: "saved", persistenceMessage: null });
    expect(storedAttempts(browser)[keyOf(lessonX)]?.prediction).toBe("Mine.");
  });

  it("does not remove a lesson that only a newer version of the page knows", () => {
    const browser = countingStorage();
    const older = tab(browser, lessonX);
    const mine = older.store.getSnapshot().portfolio;
    const newer = { version: 2, labId: lessonY.domainId, lessonId: "added-later", stage: "predict", prediction: "New.", trials: [], updatedAt: "2026-08-28T10:00:00.000Z" };
    const raw = JSON.stringify({ ...mine, attempts: { later: newer } });
    browser.values.set(key, raw);
    older.store.onStorageEvent(key);
    older.store.selectLesson(lessonY);
    older.predict("Here.");
    expect(browser.values.get(key)).toBe(raw);
    expect(older.store.getSnapshot()).toMatchObject({ persistenceStatus: "disabled", persistenceMessage: expect.stringContaining("Then reload the page"), originals: { current: true } });
  });

  it("takes a warning back once saving works again", () => {
    const browser = countingStorage();
    const a = tab(browser, lessonX);
    a.refuse(full);
    a.predict("One.");
    expect(a.store.getSnapshot().persistenceMessage).toContain("is full");
    a.refuse(undefined);
    a.record();
    expect(a.store.getSnapshot()).toMatchObject({ persistenceStatus: "saved", persistenceMessage: null });

    browser.values.set(key, "{");
    a.store.onStorageEvent(key);
    expect(a.store.getSnapshot().persistenceMessage).toContain("cannot read");
    browser.values.clear();
    a.store.onStorageEvent(null);
    expect(a.store.getSnapshot().persistenceMessage).toBeNull();
  });

  it("drops a message about a lesson when another lesson opens, but no storage warning", () => {
    const { store, refuse, predict } = tab(countingStorage(), lessonX);
    store.setMessage("That link does not lead to a lesson.");
    store.selectLesson(lessonX);
    expect(store.getSnapshot().persistenceMessage).toBeNull();
    refuse(full);
    predict("One.");
    store.selectLesson(lessonY);
    expect(store.getSnapshot().persistenceMessage).toContain("is full");
  });

  it("offers an older record it could not convert for as long as it is there", () => {
    const browser = countingStorage();
    browser.values.set("ensembleCouplingLab.learning.v1", "{\"version\":1,\"runs\":[{}]}");
    expect(tab(browser, lessonX).store.getSnapshot()).toMatchObject({ persistenceMessage: expect.stringContaining("download it under My learning"), originals: { older: true } });
    const { store, files } = tab(browser, lessonX);
    expect(store.getSnapshot()).toMatchObject({ persistenceMessage: null, originals: { current: false, older: true } });
    store.downloadOriginal("older");
    expect(files.map(([text]) => text)).toEqual(["{\"version\":1,\"runs\":[{}]}"]);
  });

  it("does not overwrite data another tab stored that it cannot read", () => {
    const browser = countingStorage();
    const a = tab(browser, lessonX);
    browser.values.set(key, "{");
    a.predict("Mine.");
    expect(browser.values.get(key)).toBe("{");
    expect(a.store.getSnapshot()).toMatchObject({ persistenceStatus: "disabled", attempt: { prediction: "Mine." }, originals: { current: true } });
    a.record();
    expect(browser.values.get(key)).toBe("{");
  });

  it("clears storage and memory, and leaves no key behind", () => {
    const browser = countingStorage();
    const { store, predict } = tab(browser, lessonX);
    predict("Gone.");
    store.clearAll();
    expect(browser.values.size).toBe(0);
    expect(store.getSnapshot()).toMatchObject({ lesson: lessonX, generation: 1, persistenceStatus: "not-needed", attempt: { stage: "orient" } });
    predict("New.");
    expect(storedAttempts(browser)[keyOf(lessonX)]?.prediction).toBe("New.");
  });

  it("keeps the work when storage cannot be cleared, and drops it when there is no storage", () => {
    const browser = countingStorage();
    const blocked = createPortfolioStore({ curriculum, demoMode: false, lesson: lessonX, storage: { ...browser.storage, removeItem: () => { throw new Error("blocked"); } } });
    blocked.replaceAttempt(setAttemptPrediction(blocked.getSnapshot().attempt, "Still here."));
    expect(blocked.clearAll()).toBe(false);
    expect(blocked.getSnapshot()).toMatchObject({ generation: 0, persistenceStatus: "failed", attempt: { prediction: "Still here." } });

    const none = createPortfolioStore({ curriculum, demoMode: false, lesson: lessonX, storage: undefined });
    none.replaceAttempt(setAttemptPrediction(none.getSnapshot().attempt, "Only here."));
    expect(none.getSnapshot()).toMatchObject({ persistenceStatus: "unavailable", attempt: { prediction: "Only here." } });
    expect(none.clearAll()).toBe(true);
    expect(none.getSnapshot()).toMatchObject({ generation: 1, persistenceStatus: "unavailable", attempt: { stage: "orient" } });
  });

  it("offers the original of data it could not open, untouched by later work", () => {
    const browser = countingStorage();
    const raw = JSON.stringify({ version: 2, active: { labId: lessonX.domainId, lessonId: lessonX.id }, attempts: { later: { version: 2, labId: lessonX.domainId, lessonId: "added-later" } } });
    browser.values.set(key, raw);
    browser.values.set(`${key}.backup`, "earlier copy");
    const { store, files, predict } = tab(browser, lessonX);
    expect(store.getSnapshot()).toMatchObject({ persistenceStatus: "disabled", originals: { current: true, backup: true } });
    store.exportPortfolio();
    expect(files).toEqual([]);
    expect(store.getSnapshot().persistenceMessage).toBe("There is nothing to export here. Download the original data instead.");
    predict("Not saved.");
    store.downloadOriginal("current");
    store.downloadOriginal("backup");
    expect(files.map(([text]) => text)).toEqual([raw, "earlier copy"]);
    expect(files.map(([, name]) => name.replace(/\d{4}-\d\d-\d\d/, "DATE"))).toEqual(["musica-mathematica-portfolio-original-DATE.json", "musica-mathematica-portfolio-copy-DATE.json"]);
    store.clearAll();
    expect(store.getSnapshot().originals).toEqual({ current: false, backup: false, older: false });
    expect(browser.values.size).toBe(0);
  });

  it("says what an export holds, and exports nothing when there is no work", () => {
    const { store, files, record, predict } = tab(countingStorage(), lessonX);
    store.exportPortfolio();
    expect(files).toEqual([]);
    expect(store.getSnapshot().persistenceMessage).toBe("There is nothing to export yet.");
    predict("The period halves.");
    record();
    store.exportPortfolio();
    expect(store.getSnapshot().persistenceMessage).toBe("Exported 1 lesson with 1 run.");
    expect(JSON.parse(files[0]?.[0] ?? "")).toEqual(store.getSnapshot().portfolio);
  });

  it("resets the demo to its example", () => {
    const browser = countingStorage();
    const files = vi.fn();
    const store = createPortfolioStore({ curriculum, storage: createDemoStorage(curriculum, browser.storage), demoMode: true, lesson: undefined, download: files });
    const example = store.getSnapshot().attempt;
    expect(example).toMatchObject({ stage: "compare", trials: [{ id: "Run A" }, { id: "Run B" }] });
    store.replaceAttempt(createAttemptV2(curriculum, example.labId, example.lessonId));
    store.clearAll();
    expect(store.getSnapshot()).toMatchObject({ attempt: example, generation: 1, persistenceMessage: "Demo data was reset." });
    expect([...browser.values.keys()]).toEqual(["musicaMathematica.demo.learning.v2"]);
  });

  it("opens an older ensemble record as before", () => {
    const browser = countingStorage();
    browser.values.set("ensembleCouplingLab.learning.v1", JSON.stringify({ version: 1, lessonId: "lock-in", stage: "predict", prediction: "They will lock.", runs: [] }));
    const { store } = tab(browser, undefined);
    expect(store.getSnapshot()).toMatchObject({ lesson: { id: "lock-in-and-order" }, attempt: { prediction: "They will lock." }, persistenceStatus: "saved" });
  });

  describe("import", () => {
    const fileOf = (value: unknown, text = typeof value === "string" ? value : JSON.stringify(value)) => ({ size: text.length, text: () => Promise.resolve(text) });
    const predicted = (lesson: LessonDefinition, prediction: string, extra: Partial<LessonAttemptV2> = {}): LessonAttemptV2 =>
      ({ version: 2, labId: lesson.domainId, lessonId: lesson.id, stage: "predict", prediction, trials: [], updatedAt: "2026-08-28T10:00:00.000Z", ...extra });
    const portfolioOf = (...attempts: LessonAttemptV2[]): LearningPortfolioV2 => ({
      version: 2, active: { labId: lessonX.domainId, lessonId: lessonX.id }, attempts: Object.fromEntries(attempts.map((item) => [attemptKey(item.labId, item.lessonId), item])),
    });
    const importState = (store: PortfolioStore) => {
      const state = store.getSnapshot().importState;
      if (state.status !== "ready") throw new Error(`Import is ${state.status}.`);
      return state;
    };
    const rows = (store: PortfolioStore) => importState(store).rows.map(({ key: name, kind, selected }) => [name, kind, selected]);

    it("adds lessons in one write, keeps the open one, and other tabs follow", async () => {
      const browser = countingStorage();
      const { store, predict } = tab(browser, lessonX);
      const second = tab(browser, lessonX);
      predict("Mine.");
      const before = browser.setCalls();
      await store.chooseImportFile(fileOf(portfolioOf(predicted(lessonY, "From the file."))));
      expect(importState(store)).toMatchObject({ otherLessons: 1, message: null, notes: [], issues: [], currentDownload: "not-needed" });
      expect(rows(store)).toEqual([[keyOf(lessonY), "add", true]]);
      expect(browser.setCalls()).toBe(before);

      expect(store.confirmImport()).toBe(true);
      expect(browser.writtenKeys.slice(before)).toEqual([key]);
      expect(store.getSnapshot()).toMatchObject({ lesson: lessonX, generation: 0, importState: { status: "closed" }, persistenceStatus: "saved", persistenceMessage: "Imported 1 lesson.", originals: { backup: false }, attempt: { prediction: "Mine." } });
      second.store.onStorageEvent(key);
      expect(Object.keys(second.store.getSnapshot().portfolio.attempts)).toHaveLength(2);
      predict("Mine, changed.");
      expect(Object.keys(storedAttempts(browser))).toHaveLength(2);
    });

    it("replaces work only when chosen, keeps a copy, restarts the open lesson, and can go back", async () => {
      const browser = countingStorage();
      const { store, predict } = tab(browser, lessonX);
      predict("Mine.");
      await store.chooseImportFile(fileOf(portfolioOf(predicted(lessonX, "From the file."))));
      expect(rows(store)).toEqual([[keyOf(lessonX), "conflict", false]]);
      expect(store.confirmImport()).toBe(false);
      store.toggleImportLesson(keyOf(lessonX));
      expect(store.confirmImport()).toBe(true);
      expect(store.getSnapshot()).toMatchObject({ generation: 1, attempt: { prediction: "From the file." }, originals: { current: false, backup: true }, persistenceMessage: "Imported 1 lesson. Your earlier version was kept in this browser until you clear local work." });

      store.openBackup();
      expect(rows(store)).toEqual([[keyOf(lessonX), "conflict", false]]);
      store.toggleImportLesson(keyOf(lessonX));
      expect(store.confirmImport()).toBe(false);
      expect(importState(store)).toMatchObject({ currentDownload: "needed", message: "Your current version of 1 lesson will be replaced and could not be kept in this browser. Download it first." });
    });

    it("asks for a download when no copy can be kept, and then replaces", async () => {
      const browser = countingStorage();
      const { store, files, predict } = tab(browser, lessonX);
      predict("Mine.");
      browser.values.set(`${key}.backup`, "{");
      await store.chooseImportFile(fileOf(portfolioOf(predicted(lessonX, "From the file."))));
      store.toggleImportLesson(keyOf(lessonX));
      store.setImportFileKept(true);
      expect(store.confirmImport()).toBe(false);
      store.setImportFileKept(true);
      expect(importState(store).currentDownload).toBe("needed");
      store.downloadCurrentForImport();
      expect(JSON.parse(files[0]?.[0] ?? "")).toEqual(store.getSnapshot().portfolio);
      expect(store.confirmImport()).toBe(false);
      expect(importState(store).currentDownload).toBe("started");
      store.setImportFileKept(true);
      expect(store.confirmImport()).toBe(true);
      expect(browser.values.get(`${key}.backup`)).toBe("{");
      expect(storedAttempts(browser)[keyOf(lessonX)]?.prediction).toBe("From the file.");
    });

    it("still tells of a conflict that the import itself ran into", async () => {
      const browser = countingStorage();
      const a = tab(browser, lessonX);
      const b = tab(browser, lessonX);
      a.refuse(full);
      a.predict("Mine.");
      a.refuse(undefined);
      b.predict("Theirs.");
      await a.store.chooseImportFile(fileOf(portfolioOf(predicted(lessonY, "From the file."))));
      expect(a.store.confirmImport()).toBe(true);
      expect(a.store.getSnapshot().persistenceMessage).toMatch(/^Another tab also changed .*kept as a copy.*Imported 1 lesson\.$/);
      expect(storedAttempts(browser)[keyOf(lessonX)]?.prediction).toBe("Mine.");
    });

    it("changes nothing when the save fails", async () => {
      const browser = countingStorage();
      const { store, refuse } = tab(browser, lessonX);
      await store.chooseImportFile(fileOf(portfolioOf(predicted(lessonY, "From the file."))));
      refuse(full);
      expect(store.confirmImport()).toBe(false);
      expect(importState(store).message).toBe("This browser could not save the import. Nothing was changed.");
      expect(store.getSnapshot().portfolio.attempts).toEqual({});
    });

    it("does not apply a refused import to the demo later", async () => {
      const browser = countingStorage();
      const demo = createDemoStorage(curriculum, browser.storage);
      let refused = false;
      const store = createPortfolioStore({
        curriculum, demoMode: true, lesson: lessonY, download: vi.fn(),
        storage: createDemoStorage(curriculum, { ...browser.storage, setItem: (name, value) => { if (refused) throw full; browser.storage.setItem(name, value); } }),
      });
      store.replaceAttempt(setAttemptPrediction(store.getSnapshot().attempt, "My work."));
      await store.chooseImportFile(fileOf(portfolioOf(predicted(lessonY, "From the file."))));
      store.toggleImportLesson(keyOf(lessonY));
      store.downloadCurrentForImport();
      store.setImportFileKept(true);
      refused = true;
      expect(store.confirmImport()).toBe(false);
      refused = false;
      store.cancelImport();
      store.selectLesson(lessonX);
      expect(store.getSnapshot().portfolio.attempts[keyOf(lessonY)]?.prediction).toBe("My work.");
      expect(demo.getItem(key)).toContain("My work.");
      expect(demo.getItem(key)).not.toContain("From the file.");
    });

    it("compares an older record without its missing times", async () => {
      const older = JSON.stringify({ version: 1, lessonId: "lock-in", stage: "predict", prediction: "They will lock.", runs: [] });
      const browser = countingStorage();
      browser.values.set("ensembleCouplingLab.learning.v1", older);
      const { store } = tab(browser, undefined);
      await store.chooseImportFile(fileOf(older));
      expect(importState(store)).toMatchObject({ rows: [{ kind: "same" }], message: "Everything in this file is already here." });
      expect(importState(store).rows[0]?.incoming.updatedAt).toBeUndefined();
    });

    it("imports for this visit only while saving is off, and never writes the main record", async () => {
      const browser = countingStorage();
      const raw = JSON.stringify({ ...portfolioOf(), attempts: { later: predicted({ ...lessonX, id: "added-later" }, "x") } });
      browser.values.set(key, raw);
      browser.values.set(`${key}.backup`, "earlier copy");
      const { store } = tab(browser, lessonX);
      await store.chooseImportFile(fileOf(portfolioOf(predicted(lessonX, "From the file."))));
      expect(store.confirmImport()).toBe(true);
      expect(store.getSnapshot()).toMatchObject({ generation: 1, attempt: { prediction: "From the file." }, persistenceMessage: expect.stringContaining("stored data could not be opened") });
      expect(browser.values.get(key)).toBe(raw);

      const none = createPortfolioStore({ curriculum, demoMode: false, lesson: lessonX, storage: undefined });
      await none.chooseImportFile(fileOf(portfolioOf(predicted(lessonX, "From the file."))));
      expect(none.confirmImport()).toBe(true);
      expect(none.getSnapshot().persistenceMessage).toBe("Imported for this visit only. This browser is not saving your work. Export it before you close this page.");
      await none.chooseImportFile(fileOf(portfolioOf(predicted(lessonX, "Another."))));
      none.toggleImportLesson(keyOf(lessonX));
      expect(none.confirmImport()).toBe(false);
      expect(importState(none).currentDownload).toBe("needed");
    });

    it.each(["with", "without"])("compares again when another tab saves, %s its storage event", async (event) => {
      const browser = countingStorage();
      const { store } = tab(browser, lessonX);
      const second = tab(browser, lessonY);
      await store.chooseImportFile(fileOf(portfolioOf(predicted(lessonX, "File X."), predicted(lessonY, "File Y."))));
      store.toggleImportLesson(keyOf(lessonX));
      expect(rows(store)).toEqual([[keyOf(lessonX), "add", false], [keyOf(lessonY), "add", true]]);
      second.predict("Second tab.");
      if (event === "with") store.onStorageEvent(key);
      else {
        store.toggleImportLesson(keyOf(lessonX));
        store.toggleImportLesson(keyOf(lessonX));
        expect(store.confirmImport()).toBe(false);
      }
      expect(rows(store)).toEqual([[keyOf(lessonX), "add", false], [keyOf(lessonY), "conflict", false]]);
      expect(importState(store).message).toBe("Another tab saved work, so this list was updated.");
      expect(storedAttempts(browser)[keyOf(lessonY)]?.prediction).toBe("Second tab.");
    });

    it("follows only the last choice, and none after cancelling", async () => {
      const { store } = tab(countingStorage(), lessonX);
      let finish: (text: string) => void = () => undefined;
      const slow = store.chooseImportFile({ size: 9, text: () => new Promise((resolve) => { finish = resolve; }) });
      expect(store.getSnapshot().importState).toEqual({ status: "reading" });
      await store.chooseImportFile(fileOf(portfolioOf(predicted(lessonY, "Second."))));
      finish(JSON.stringify(portfolioOf(predicted(lessonX, "First."))));
      await slow;
      expect(rows(store)).toEqual([[keyOf(lessonY), "add", true]]);

      const cancelled = store.chooseImportFile(fileOf(portfolioOf(predicted(lessonX, "First."))));
      store.cancelImport();
      await cancelled;
      expect(store.getSnapshot().importState).toEqual({ status: "closed" });
    });

    it("explains a file it refuses and says when there is nothing new", async () => {
      const { store, predict } = tab(countingStorage(), lessonX);
      await store.chooseImportFile(fileOf("{"));
      expect(store.getSnapshot().importState).toEqual({ status: "rejected", message: "This file is not a Musica Mathematica portfolio. Choose the .json file you got from \"Export portfolio\"." });
      await store.chooseImportFile({ size: 9, text: () => Promise.reject(new Error("gone")) });
      expect(store.getSnapshot().importState).toEqual({ status: "rejected", message: "The file could not be read. Try choosing it again." });
      store.openBackup();
      expect(store.getSnapshot().importState).toEqual({ status: "rejected", message: "There is no kept copy in this browser." });
      predict("Mine.");
      await store.chooseImportFile(fileOf(store.getSnapshot().portfolio));
      expect(importState(store).message).toBe("Everything in this file is already here.");
      expect(store.confirmImport()).toBe(false);
    });

    it("names what a file loses, and the lesson an older record becomes", async () => {
      const { store } = tab(countingStorage(), lessonX);
      await store.chooseImportFile(fileOf({ ...portfolioOf(), attempts: {
        a: predicted({ ...lessonX, id: "added-later" }, "x"), b: 7, c: predicted(lessonX, "x".repeat(16_385), { stage: "experiment", trials: [{}, {}] as unknown as LessonAttemptV2["trials"] }),
      } }));
      expect(importState(store).issues).toEqual([
        "1 lesson in this file is not part of this version and will be left out. Keep the file.",
        "1 lesson in this file is damaged and will be left out.",
        `${lessonX.title}: 2 runs cannot be opened by this version or are above the limit of 12 and will be left out.`,
        `${lessonX.title}: a text is longer than 16,384 characters and will be shortened.`,
      ]);
      await store.chooseImportFile(fileOf({ version: 1, lessonId: "lock-in", stage: "predict", prediction: "They lock.", runs: [] }));
      const title = curriculum.lessonById("ensemble-dynamics", "lock-in-and-order")?.title;
      expect(importState(store).notes).toEqual([`From the older Ensemble Coupling Lab. It becomes the lesson ${title}.`]);
    });

    it("works on the demo record only, where the example is not the learner's work", async () => {
      const browser = countingStorage();
      browser.values.set(key, "ordinary");
      browser.values.set(`${key}.backup`, "ordinary copy");
      const store = createPortfolioStore({ curriculum, storage: createDemoStorage(curriculum, browser.storage), demoMode: true, lesson: undefined, download: vi.fn() });
      const { lesson } = store.getSnapshot();
      await store.chooseImportFile(fileOf(portfolioOf(predicted(lesson, "First file."))));
      expect(rows(store)).toEqual([[keyOf(lesson), "add", true]]);
      expect(importState(store).notes).toEqual(["Imports into the demo portfolio. Your ordinary portfolio is not changed."]);
      expect(store.confirmImport()).toBe(true);
      await store.chooseImportFile(fileOf(portfolioOf(predicted(lesson, "Second file."))));
      store.toggleImportLesson(keyOf(lesson));
      expect(store.confirmImport()).toBe(true);
      expect([...browser.values.keys()].sort()).toEqual([key, `${key}.backup`, "musicaMathematica.demo.learning.v2", "musicaMathematica.demo.learning.v2.backup"].sort());
      expect([browser.values.get(key), browser.values.get(`${key}.backup`)]).toEqual(["ordinary", "ordinary copy"]);
    });
  });
});

function countingStorage() {
  const values = new Map<string, string>();
  const writtenKeys: string[] = [];
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { writtenKeys.push(key); values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  return { storage, values, writtenKeys, setCalls: () => writtenKeys.length };
}
