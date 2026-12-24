import { describe, expect, it } from "vitest";
import type { LessonAttemptV1 } from "./legacy/schema";
import { createAttemptV2, createPortfolio, updateAttempt } from "./aggregate";
import {
  legacyPortfolioStorageKey,
  maximumRawPortfolioJsonBytes,
  maximumResponseCodePoints,
  portfolioStorageKey,
  portfolioBackupStorageKey,
  type LearningPortfolioV2,
  type TrialSnapshotV2,
} from "./schema";
import { readPortfolioFile } from "./import";
import {
  clearPortfolio,
  commitPortfolioImport,
  exportPortfolioJson,
  loadPortfolioDetailed,
  portfolioNormalizationNotice,
  readStoredOriginals,
  savePortfolioDetailed,
} from "./repository";
import { testCurriculum } from "./curriculumFixture.test-helper";

const legacyLatencyAttempt: LessonAttemptV1 = {
  version: 1,
  lessonId: "latency",
  stage: "experiment",
  prediction: "A historical prediction.",
  runs: [{
    id: "Legacy run",
    durationSeconds: 1,
    config: {
      musicianCount: 4,
      tempoBpm: 120,
      tempoSpreadBpm: 5,
      couplingStrength: 1,
      latencySeconds: 0.075,
      jitterSeconds: 0.01,
      topology: "leader-follower",
      repertoireTexture: "pulse",
      clickTrackStrength: 0,
    },
    metrics: {
      coherence: 0.8,
      phaseSpread: 0.2,
      phaseSpreadEquivalentMs: 10,
      peerCouplingShare: 0.5,
      modelLatencyBudgetSeconds: 0.1,
      leaderToFollowerPhaseLagMs: 4,
      sectionCoherences: null,
    },
  }],
};

class MemoryStorage {
  readonly values = new Map<string, string>();
  setCalls = 0;

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.setCalls += 1;
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

describe("portfolio repository", () => {
  it("prefers a valid v2 portfolio over a retained v1 record", () => {
    const storage = new MemoryStorage();
    const attempt = createAttemptV2(
      testCurriculum,
      "rhythm-meter",
      "cycles-and-euclidean-rhythm",
      "2026-08-28T10:00:00.000Z",
    );
    const expected = updateAttempt(testCurriculum, createPortfolio(testCurriculum), attempt);
    expect(savePortfolioDetailed(expected, storage, testCurriculum).persistenceStatus).toBe("saved");
    storage.setItem(legacyPortfolioStorageKey, JSON.stringify(legacyLatencyAttempt));
    expect(loadPortfolioDetailed(storage, testCurriculum, "2026-08-28T10:01:00.000Z").portfolio).toEqual(expected);
  });

  it("falls back from corrupt v2 to v1 and writes the migrated v2 record", () => {
    const storage = new MemoryStorage();
    storage.setItem(portfolioStorageKey, "{");
    storage.setItem(legacyPortfolioStorageKey, JSON.stringify(legacyLatencyAttempt));
    const loaded = loadPortfolioDetailed(storage, testCurriculum, "2026-08-28T10:00:00.000Z").portfolio;
    expect(loaded.active).toEqual({ labId: "ensemble-dynamics", lessonId: "delay-jitter-topology" });
    expect(storage.getItem(portfolioStorageKey)).not.toBeNull();
    expect(storage.getItem(legacyPortfolioStorageKey)).not.toBeNull();
  });

  it("says so when an older saved record cannot be converted, and leaves it in place", () => {
    const storage = new MemoryStorage();
    storage.setItem(legacyPortfolioStorageKey, "{");

    const loaded = loadPortfolioDetailed(storage, testCurriculum);

    expect(loaded.source).toBe("empty");
    expect(loaded.notice).toContain("could not be converted");
    expect(storage.getItem(legacyPortfolioStorageKey)).toBe("{");
  });

  it("does not turn a record of an unknown older lesson into an empty portfolio", () => {
    const storage = new MemoryStorage();
    storage.setItem(legacyPortfolioStorageKey, JSON.stringify({ ...legacyLatencyAttempt, lessonId: "constructor" }));

    expect(loadPortfolioDetailed(storage, testCurriculum).notice).toContain("could not be converted");
    expect(storage.getItem(portfolioStorageKey)).toBeNull();
  });

  it("reports runs of an older record that could not be converted", () => {
    const storage = new MemoryStorage();
    const [run] = legacyLatencyAttempt.runs;
    const runs = [run, { ...run!, config: { ...run!.config, latencySeconds: 5 } }];
    storage.setItem(legacyPortfolioStorageKey, JSON.stringify({ ...legacyLatencyAttempt, runs }));

    const loaded = loadPortfolioDetailed(storage, testCurriculum);
    expect(loaded.portfolio.attempts["ensemble-dynamics:delay-jitter-topology"]?.trials).toHaveLength(1);
    expect(loaded.notice).toBe("1 run saved by an older version could not be converted and was left out. The older data was left unchanged in this browser until you clear local work.");
  });

  it("exports sanitized compact JSON and clears both schema keys", () => {
    const storage = new MemoryStorage();
    const portfolio = createPortfolio(testCurriculum);
    storage.setItem(portfolioStorageKey, "v2");
    storage.setItem(legacyPortfolioStorageKey, "v1");
    expect(exportPortfolioJson(portfolio, testCurriculum)).toEqual({ json: JSON.stringify(portfolio), lessons: 0, runs: 0 });
    expect(clearPortfolio(storage)).toBe("cleared");
    expect(storage.getItem(portfolioStorageKey)).toBeNull();
    expect(storage.getItem(legacyPortfolioStorageKey)).toBeNull();
  });

  it("keeps the established storage keys stable", () => {
    expect(portfolioStorageKey).toBe("musicaMathematica.learning.v2");
    expect(legacyPortfolioStorageKey).toBe("ensembleCouplingLab.learning.v1");
    expect(portfolioBackupStorageKey).toBe("musicaMathematica.learning.v2.backup");
  });

  it("keeps a copy of unreadable v2 data and says so before the first save replaces it", () => {
    const storage = new MemoryStorage();
    const unreadable = JSON.stringify({ version: 2, active: {}, attempts: [] });
    storage.values.set(portfolioStorageKey, unreadable);

    const loaded = loadPortfolioDetailed(storage, testCurriculum);
    expect(loaded).toMatchObject({ source: "empty", normalizationStatus: "invalid", automaticPersistenceEnabled: true });
    expect(loaded.notice).toContain("could not be read");
    savePortfolioDetailed(loaded.portfolio, storage, testCurriculum);

    expect(storage.values.get(portfolioBackupStorageKey)).toBe(unreadable);
    expect(storage.values.get(portfolioStorageKey)).not.toBe(unreadable);
    expect(clearPortfolio(storage)).toBe("cleared");
    expect(storage.values.has(portfolioBackupStorageKey)).toBe(false);
  });

  it("keeps every valid attempt when the stored active lesson is unknown", () => {
    const storage = new MemoryStorage();
    const portfolio = updateAttempt(testCurriculum, createPortfolio(testCurriculum), {
      ...createAttemptV2(testCurriculum, "ensemble-dynamics", "lock-in-and-order", "2026-08-28T10:00:00.000Z"),
      stage: "predict",
      prediction: "Stronger coupling raises coherence.",
    });
    storage.values.set(portfolioStorageKey, JSON.stringify({ ...portfolio, active: { labId: "ensemble-dynamics", lessonId: "added-later" } }));

    const loaded = loadPortfolioDetailed(storage, testCurriculum);

    expect(loaded.source).toBe("v2");
    expect(loaded.portfolio.active).toEqual({ labId: "phase-proportion", lessonId: "from-bpm-to-period" });
    expect(loaded.portfolio.attempts["ensemble-dynamics:lock-in-and-order"]?.prediction).toBe("Stronger coupling raises coherence.");
  });

  it("does not trust a storage adapter that silently ignores the backup key", () => {
    const values = new Map([[portfolioStorageKey, "{"]]);
    const loaded = loadPortfolioDetailed({
      getItem: (key) => key === portfolioStorageKey ? values.get(key) ?? null : null,
      setItem: (key, value) => { if (key === portfolioStorageKey) values.set(key, value); },
      removeItem: () => undefined,
    }, testCurriculum);

    expect(loaded).toMatchObject({ normalizationStatus: "blocked", automaticPersistenceEnabled: false });
    expect(loaded.notice).toContain("Saving is off");
  });

  it("keeps the other lessons when the active attempt cannot be read, with a copy of the original", () => {
    const storage = new MemoryStorage();
    const portfolio = updateAttempt(testCurriculum, createPortfolio(testCurriculum), {
      ...createAttemptV2(testCurriculum, "ensemble-dynamics", "lock-in-and-order", "2026-08-28T10:00:00.000Z"),
      stage: "predict",
      prediction: "Stronger coupling raises coherence.",
    });
    const broken = { ...createAttemptV2(testCurriculum, "phase-proportion", "from-bpm-to-period", "2026-08-28T10:00:00.000Z"), stage: "finished" };
    const raw = JSON.stringify({
      ...portfolio,
      active: { labId: "phase-proportion", lessonId: "from-bpm-to-period" },
      attempts: { ...portfolio.attempts, "phase-proportion:from-bpm-to-period": broken },
    });
    storage.values.set(portfolioStorageKey, raw);

    const loaded = loadPortfolioDetailed(storage, testCurriculum);

    expect(loaded.source).toBe("v2");
    expect(loaded.portfolio.attempts["ensemble-dynamics:lock-in-and-order"]?.prediction).toBe("Stronger coupling raises coherence.");
    expect(loaded.portfolio.attempts["phase-proportion:from-bpm-to-period"]).toBeUndefined();
    expect(storage.values.get(portfolioBackupStorageKey)).toBe(raw);
    expect(loaded.notice).toContain("copy");
  });

  it("does not drop attempts on load when the backup slot already holds other data", () => {
    const storage = new MemoryStorage();
    const portfolio = createPortfolio(testCurriculum);
    const later = { ...createAttemptV2(testCurriculum, "phase-proportion", "from-bpm-to-period", "2026-08-28T10:00:00.000Z"), lessonId: "added-later" };
    const raw = JSON.stringify({ ...portfolio, attempts: { "phase-proportion:added-later": later } });
    storage.values.set(portfolioStorageKey, raw);
    storage.values.set(portfolioBackupStorageKey, "earlier unreadable data");

    const loaded = loadPortfolioDetailed(storage, testCurriculum);

    expect(loaded).toMatchObject({ persistenceStatus: "disabled", automaticPersistenceEnabled: false });
    expect(storage.values.get(portfolioStorageKey)).toBe(raw);
    expect(storage.values.get(portfolioBackupStorageKey)).toBe("earlier unreadable data");
  });

  it("keeps the original before a load rewrites it without attempts for lessons this build lacks", () => {
    const storage = new MemoryStorage();
    const portfolio = createPortfolio(testCurriculum);
    const later = { ...createAttemptV2(testCurriculum, "phase-proportion", "from-bpm-to-period", "2026-08-28T10:00:00.000Z"), lessonId: "added-later" };
    const raw = JSON.stringify({ ...portfolio, attempts: { "phase-proportion:added-later": later } });
    storage.values.set(portfolioStorageKey, raw);

    const loaded = loadPortfolioDetailed(storage, testCurriculum);

    expect(loaded.portfolio.attempts).toEqual({});
    expect(storage.values.get(portfolioStorageKey)).not.toBe(raw);
    expect(storage.values.get(portfolioBackupStorageKey)).toBe(raw);

    storage.values.set(portfolioStorageKey, `${raw} `);
    loadPortfolioDetailed(storage, testCurriculum);
    expect(storage.values.get(portfolioBackupStorageKey)).toBe(raw);
  });

  it("does not replace unreadable v2 data when no copy can be kept", () => {
    const values = new Map([[portfolioStorageKey, "{"]]);
    const loaded = loadPortfolioDetailed({
      getItem: (key) => values.get(key) ?? null,
      setItem: () => { throw new Error("quota"); },
      removeItem: () => undefined,
    }, testCurriculum);

    expect(loaded).toMatchObject({ normalizationStatus: "blocked", automaticPersistenceEnabled: false });
    expect(values.get(portfolioStorageKey)).toBe("{");
  });

  it("leaves oversized v2 storage untouched and disables automatic persistence", () => {
    const storage = new MemoryStorage();
    const oversized = "x".repeat(maximumRawPortfolioJsonBytes + 1);
    storage.values.set(portfolioStorageKey, oversized);
    storage.values.set(legacyPortfolioStorageKey, JSON.stringify(legacyLatencyAttempt));

    const loaded = loadPortfolioDetailed(storage, testCurriculum);

    expect(loaded.normalizationStatus).toBe("blocked");
    expect(loaded.persistenceStatus).toBe("disabled");
    expect(loaded.automaticPersistenceEnabled).toBe(false);
    expect(storage.values.get(portfolioStorageKey)).toBe(oversized);
    expect(storage.setCalls).toBe(0);
  });

  it("does not parse or rewrite an oversized legacy record", () => {
    const storage = new MemoryStorage();
    const oversized = "x".repeat(maximumRawPortfolioJsonBytes + 1);
    storage.values.set(legacyPortfolioStorageKey, oversized);

    const loaded = loadPortfolioDetailed(storage, testCurriculum);

    expect(loaded.persistenceStatus).toBe("disabled");
    expect(loaded.automaticPersistenceEnabled).toBe(false);
    expect(storage.values.has(portfolioStorageKey)).toBe(false);
    expect(storage.values.get(legacyPortfolioStorageKey)).toBe(oversized);
    expect(storage.setCalls).toBe(0);
  });

  it("returns the normalized saved portfolio and reports storage failures", () => {
    const storage = new MemoryStorage();
    const attempt = {
      ...createAttemptV2(
        testCurriculum,
        "phase-proportion",
        "from-bpm-to-period",
        "2026-08-28T10:00:00.000Z",
      ),
      stage: "experiment" as const,
      prediction: "🎼".repeat(maximumResponseCodePoints + 1),
    };
    const portfolio = {
      ...createPortfolio(testCurriculum),
      attempts: { "phase-proportion:from-bpm-to-period": attempt },
    };

    const saved = savePortfolioDetailed(portfolio, storage, testCurriculum);
    expect(saved.normalizationStatus).toBe("normalized");
    expect(saved.persistenceStatus).toBe("saved");
    expect(Array.from(saved.portfolio?.attempts["phase-proportion:from-bpm-to-period"]
      ?.prediction ?? "")).toHaveLength(maximumResponseCodePoints);

    const failed = savePortfolioDetailed(portfolio, {
      getItem: () => null,
      setItem: () => { throw new Error("quota"); },
      removeItem: () => undefined,
    }, testCurriculum);
    expect(failed.persistenceStatus).toBe("failed");
    expect(failed.notice).toContain("unavailable");
  });
});

describe("the copy kept of stored data", () => {
  const key = "phase-proportion:from-bpm-to-period";
  const run = (id: string, bpm: number): TrialSnapshotV2 => ({
    id, labId: "phase-proportion", lessonId: "from-bpm-to-period", protocolId: "phase-proportion.from-bpm-to-period.v1",
    deterministic: true, recordedAt: "2026-08-28T10:00:00.000Z", factors: { bpm, beatsPerBar: 4 }, observables: [], trace: [],
    provenance: { source: "model", calibration: "uncalibrated", method: "test" },
  });
  const stored = (trials: readonly TrialSnapshotV2[], change: object = {}) => ({
    ...createPortfolio(testCurriculum),
    attempts: { [key]: {
      ...createAttemptV2(testCurriculum, "phase-proportion", "from-bpm-to-period", "2026-08-28T10:00:00.000Z"),
      stage: "experiment", prediction: "The period halves.", trials, ...change,
    } },
  });
  const load = (raw: string, backup?: string) => {
    const storage = new MemoryStorage();
    storage.values.set(portfolioStorageKey, raw);
    if (backup !== undefined) storage.values.set(portfolioBackupStorageKey, backup);
    return { loaded: loadPortfolioDetailed(storage, testCurriculum), storage, current: storage.values.get(portfolioStorageKey), backup: storage.values.get(portfolioBackupStorageKey) };
  };
  const twoRuns = stored([run("Run A", 90), run("Run B", 120)]);

  it.each([
    ["other white space", JSON.stringify(twoRuns, null, 2)],
    ["another spelling of a time and empty texts", JSON.stringify({ ...twoRuns, attempts: { [key]: { ...twoRuns.attempts[key], updatedAt: "2026-08-28T12:00:00+02:00", explanation: " " } } })],
  ])("is not made for %s, and nothing is reported", (_name, raw) => {
    const { loaded, current, backup } = load(raw);
    expect(loaded.notice).toBeUndefined();
    expect(JSON.parse(current ?? "")).toEqual(twoRuns);
    expect(backup).toBeUndefined();
  });

  it.each([
    ["a field of the portfolio", { ...twoRuns, theme: "dark" }],
    ["a field of a lesson", { ...twoRuns, attempts: { [key]: { ...twoRuns.attempts[key], mood: "calm" } } }],
    ["an answer that is not text", { ...twoRuns, attempts: { [key]: { ...twoRuns.attempts[key], explanation: ["a", "b"] } } }],
    ["the end of a very long reading", { ...twoRuns, attempts: { [key]: { ...twoRuns.attempts[key], trials: twoRuns.attempts[key]?.trials.map((trial) => ({ ...trial, observables: [{ id: "value", label: "Value", value: "x".repeat(20_000), unit: null, aggregation: "instantaneous", claimId: "model.deterministic" }] })) } } }],
    ["a reading of a new kind", { ...twoRuns, attempts: { [key]: { ...twoRuns.attempts[key], trials: twoRuns.attempts[key]?.trials.map((trial) => ({ ...trial, observables: [{ id: "value", label: "Value", value: 1, unit: null, aggregation: "median", claimId: "model.deterministic" }] })) } } }],
  ])("is made when %s is left out, and the notice says so", (_name, value) => {
    const raw = JSON.stringify(value);
    const { loaded, backup } = load(raw);
    expect(loaded.notice).toBe("Some details of the saved data could not be opened by this version and were left out. A copy of the original data was kept.");
    expect(backup).toBe(raw);
  });

  it("turns saving off when a text would be shortened and no copy can be kept", () => {
    const raw = JSON.stringify(stored([], { prediction: "x".repeat(maximumResponseCodePoints + 1) }));
    const { loaded, current } = load(raw, "{");
    expect(loaded).toMatchObject({ persistenceStatus: "disabled", automaticPersistenceEnabled: false, notice: expect.stringContaining("texts or details") });
    expect(current).toBe(raw);
  });

  it("is not replaced by unreadable data", () => {
    const copy = JSON.stringify(twoRuns);
    const { loaded, current, backup } = load("{", copy);
    expect(loaded).toMatchObject({ persistenceStatus: "disabled", automaticPersistenceEnabled: false });
    expect([current, backup]).toEqual(["{", copy]);
  });

  const unreadableRun = JSON.stringify(stored([run("Run A", 90), run("Run B", 120), run("Run 3", 1001)]));

  it("holds the original when a run is left out, and the notice counts runs", () => {
    const { loaded, current, backup } = load(unreadableRun);
    expect(loaded.notice).toBe("1 saved run could not be opened by this version and was left out. A copy of the original data was kept.");
    expect(JSON.parse(current ?? "")).toEqual(twoRuns);
    expect(backup).toBe(unreadableRun);
  });

  it.each([
    ["unreadable data", "{"],
    ["another prediction", JSON.stringify(stored([run("Run A", 90)], { prediction: "Another idea." }))],
    ["a run that is not here", JSON.stringify(stored([run("Run A", 91)]))],
    ["a lesson this version cannot open", JSON.stringify({ ...twoRuns, attempts: { later: { ...twoRuns.attempts[key], lessonId: "added-later" } } })],
  ])("turns saving off instead of replacing a copy with %s", (_name, copy) => {
    const { loaded, storage, current, backup } = load(unreadableRun, copy);
    expect(loaded).toMatchObject({ persistenceStatus: "disabled", automaticPersistenceEnabled: false });
    expect(loaded.notice).toBe("Some saved runs cannot be opened by this version. Saving is off so nothing is overwritten. Download the original data first. Then you can clear local work to turn saving on again.");
    expect([current, backup]).toEqual([unreadableRun, copy]);
    expect(readStoredOriginals(storage)).toEqual({ current: unreadableRun, backup: copy, older: null });
  });

  it("replaces an earlier copy whose work is all still here", () => {
    const { loaded, backup } = load(unreadableRun, JSON.stringify(stored([run("Run A", 90)])));
    expect(loaded.automaticPersistenceEnabled).toBe(true);
    expect(backup).toBe(unreadableRun);
  });

  it("is made for a shortened text, which is reported as trimmed", () => {
    const raw = JSON.stringify(stored([], { prediction: "x".repeat(maximumResponseCodePoints + 1) }));
    const { loaded, backup } = load(raw);
    expect(loaded.notice).toBe(portfolioNormalizationNotice);
    expect(backup).toBe(raw);
  });

  it("reads originals without failing when storage is missing or throws", () => {
    const empty = { current: null, backup: null, older: null };
    expect(readStoredOriginals(undefined)).toEqual(empty);
    expect(readStoredOriginals({ getItem: () => { throw new Error("blocked"); }, setItem: () => undefined, removeItem: () => undefined })).toEqual(empty);
  });
});

describe("storage that refuses", () => {
  const portfolio = createPortfolio(testCurriculum);
  const named = (name: string) => Object.assign(new Error("full"), { name });
  const refusing = (error: Error) => ({ getItem: () => null, setItem: () => { throw error; }, removeItem: () => undefined });
  const full = "This browser's storage for this site is full, so new work is not being saved. Export your portfolio now.";

  it.each([
    [named("QuotaExceededError"), full],
    [named("NS_ERROR_DOM_QUOTA_REACHED"), full],
    [new Error("blocked"), "Browser storage is unavailable. Export the portfolio before leaving."],
  ])("names the reason a save failed (%s)", (error, notice) => {
    expect(savePortfolioDetailed(portfolio, refusing(error), testCurriculum)).toMatchObject({ persistenceStatus: "failed", notice });
  });

  it("reports full storage when a load cannot write back", () => {
    const raw = JSON.stringify(portfolio, null, 2);
    const loaded = loadPortfolioDetailed({ ...refusing(named("QuotaExceededError")), getItem: (key) => key === portfolioStorageKey ? raw : null }, testCurriculum);
    expect(loaded).toMatchObject({ persistenceStatus: "failed", notice: full });
  });

  it("works without storage and with storage that cannot be read", () => {
    const blocked = { ...refusing(new Error("blocked")), getItem: () => { throw new Error("blocked"); } };
    const blockedMain = { ...blocked, getItem: (key: string) => { if (key === portfolioStorageKey) throw new Error("blocked"); return null; } };
    for (const storage of [undefined, blocked, blockedMain]) {
      expect(loadPortfolioDetailed(storage, testCurriculum)).toMatchObject({ source: "empty", persistenceStatus: "unavailable", automaticPersistenceEnabled: false });
    }
    expect(savePortfolioDetailed(portfolio, undefined, testCurriculum).persistenceStatus).toBe("unavailable");
  });

  it("tells a missing storage from one that fails to clear, and then changes nothing", () => {
    expect(clearPortfolio(undefined)).toBe("no-storage");
    const storage = new MemoryStorage();
    storage.values.set(portfolioStorageKey, "v2");
    storage.values.set(portfolioBackupStorageKey, "copy");
    storage.removeItem = (key) => {
      if (key === portfolioBackupStorageKey) throw new Error("blocked");
      storage.values.delete(key);
    };
    expect(clearPortfolio(storage)).toBe("failed");
    expect(Object.fromEntries(storage.values)).toEqual({ [portfolioStorageKey]: "v2", [portfolioBackupStorageKey]: "copy" });
  });
});

const oversized = (() => {
  const attempt = {
    ...createAttemptV2(testCurriculum, "phase-proportion", "from-bpm-to-period", "2026-08-28T10:00:00.000Z"),
    stage: "experiment" as const,
    prediction: "The period halves.",
    trials: Array.from({ length: 12 }, (_, index): TrialSnapshotV2 => ({
      id: `Run ${index}`, labId: "phase-proportion", lessonId: "from-bpm-to-period", protocolId: "phase-proportion.from-bpm-to-period.v1",
      deterministic: true, recordedAt: "2026-08-28T10:00:00.000Z", factors: { bpm: 90, beatsPerBar: 4 }, trace: [],
      observables: Array.from({ length: 24 }, (_unused, item) => ({ id: `o${item}`, label: "l", value: "🎼".repeat(1024), unit: null, aggregation: "instantaneous", claimId: "synthetic" })),
      provenance: { source: "model", calibration: "uncalibrated", method: "test" },
      note: "🎼".repeat(maximumResponseCodePoints),
    })),
  };
  // Three times the same content under three lessons gives about 5.9 MB.
  const lessons = ["from-bpm-to-period", "second", "third"];
  const curriculum = {
    defaultLesson: testCurriculum.defaultLesson,
    lessonById: (domainId: string, lessonId: string) => domainId === "phase-proportion" && lessons.includes(lessonId)
      ? { ...testCurriculum.defaultLesson, id: lessonId } : undefined,
  };
  const portfolio = {
    ...createPortfolio(curriculum),
    attempts: Object.fromEntries(lessons.map((lessonId) => [`phase-proportion:${lessonId}`, {
      ...attempt, lessonId, trials: attempt.trials.map((trial) => ({ ...trial, lessonId })),
    }])),
  };
  return { curriculum, portfolio };
})();

describe("a portfolio above the size limit", () => {
  const { curriculum, portfolio } = oversized;
  const notice = "Your portfolio is larger than this browser can keep. Export it, then remove lessons you no longer need.";

  it("stays complete in memory, is not saved, and is exported in full", () => {
    const storage = new MemoryStorage();
    const saved = savePortfolioDetailed(portfolio, storage, curriculum);
    expect(saved).toMatchObject({ normalizationStatus: "blocked", persistenceStatus: "disabled", notice });
    expect(saved.portfolio).toEqual(portfolio);
    expect(storage.setCalls).toBe(0);
    const exported = exportPortfolioJson(portfolio, curriculum);
    expect(exported).toMatchObject({ lessons: 3, runs: 36 });
    expect(JSON.parse(exported?.json ?? "")).toEqual(portfolio);
  });

  it("opens completely when stored that way, and leaves the stored value alone", () => {
    const storage = new MemoryStorage();
    storage.values.set(portfolioStorageKey, JSON.stringify(portfolio));
    const loaded = loadPortfolioDetailed(storage, curriculum);
    expect(loaded).toMatchObject({ normalizationStatus: "blocked", persistenceStatus: "disabled", notice });
    expect(loaded.portfolio).toEqual(portfolio);
    expect(storage.setCalls).toBe(0);
  });
});

describe("saving an import", () => {
  const key = "phase-proportion:from-bpm-to-period";
  const withPrediction = (prediction: string): LearningPortfolioV2 => updateAttempt(testCurriculum, createPortfolio(testCurriculum), {
    ...createAttemptV2(testCurriculum, "phase-proportion", "from-bpm-to-period", "2026-08-28T10:00:00.000Z"), stage: "predict", prediction,
  });
  const current = withPrediction("Here.");
  const next = withPrediction("From the file.");
  const commit = (storage: MemoryStorage, change: Partial<Parameters<typeof commitPortfolioImport>[1]> = {}) => {
    storage.values.set(portfolioStorageKey, JSON.stringify(current));
    return commitPortfolioImport(storage, { current, next, replacesWork: true, currentWasDownloaded: false, ...change }, testCurriculum);
  };
  const stored = (storage: MemoryStorage) => [storage.values.get(portfolioStorageKey), storage.values.get(portfolioBackupStorageKey)];

  it("makes no copy when nothing is replaced, or when the learner has the file", () => {
    for (const change of [{ replacesWork: false }, { currentWasDownloaded: true }]) {
      const storage = new MemoryStorage();
      storage.values.set(portfolioBackupStorageKey, "{");
      expect(commit(storage, change)).toEqual({ status: "saved", portfolio: next, json: JSON.stringify(next), copy: "not-needed" });
      expect(stored(storage)).toEqual([JSON.stringify(next), "{"]);
    }
  });

  it("keeps a copy that can be imported again", () => {
    const storage = new MemoryStorage();
    expect(commit(storage)).toMatchObject({ status: "saved", copy: "kept" });
    const copy = readPortfolioFile(storage.values.get(portfolioBackupStorageKey) ?? "", testCurriculum, "2026-08-28T10:00:00.000Z");
    expect(copy).toMatchObject({ status: "ready", issues: [], portfolio: { attempts: current.attempts } });
  });

  it.each([
    ["unreadable data", "{"],
    ["a lesson this version cannot open", JSON.stringify({ ...current, attempts: { later: { ...current.attempts[key], lessonId: "added-later" } } })],
    ["earlier work", JSON.stringify(withPrediction("Earlier."))],
  ])("asks for a download when the slot holds %s", (_name, copy) => {
    const storage = new MemoryStorage();
    storage.values.set(portfolioBackupStorageKey, copy);
    expect(commit(storage)).toEqual({ status: "copy-needed" });
    expect(stored(storage)).toEqual([JSON.stringify(current), copy]);
  });

  it("replaces a copy whose work is all in the current portfolio", () => {
    const storage = new MemoryStorage();
    storage.values.set(portfolioBackupStorageKey, JSON.stringify(createPortfolio(testCurriculum)));
    expect(commit(storage)).toMatchObject({ status: "saved", copy: "kept" });
    expect(stored(storage)).toEqual([JSON.stringify(next), JSON.stringify(current)]);
  });

  it.each([undefined, JSON.stringify(createPortfolio(testCurriculum))])("leaves both keys as they were when the save fails", (copy) => {
    const storage = new MemoryStorage();
    if (copy !== undefined) storage.values.set(portfolioBackupStorageKey, copy);
    const write = storage.setItem.bind(storage);
    storage.setItem = (name, value) => {
      if (name === portfolioStorageKey) throw new Error("quota");
      write(name, value);
    };
    expect(commit(storage)).toEqual({ status: "save-failed" });
    expect(stored(storage)).toEqual([JSON.stringify(current), copy]);
  });

  it("asks for a download when the copy cannot be written", () => {
    const storage = new MemoryStorage();
    storage.setItem = () => { throw new Error("quota"); };
    expect(commit(storage)).toEqual({ status: "copy-needed" });
    expect(stored(storage)).toEqual([JSON.stringify(current), undefined]);
  });

  it("writes nothing when the result is above the size limit", () => {
    const storage = new MemoryStorage();
    expect(commitPortfolioImport(storage, { current: oversized.portfolio, next: oversized.portfolio, replacesWork: true, currentWasDownloaded: false }, oversized.curriculum)).toEqual({ status: "too-large" });
    expect(storage.setCalls).toBe(0);
  });
});
