import { describe, expect, it } from "vitest";
import type { LegacyEnsembleConfig, LegacyEnsembleMetrics, LessonAttemptV1 } from "./schema";
import { legacyLessonMapping, migrateLegacyJson, migrateLessonAttemptV1 } from "./migration";
import { isLessonAttemptV1 } from "./validate";
import { testCurriculum } from "../curriculumFixture.test-helper";

const timestamp = "2026-08-28T10:00:00.000Z";
const legacyMetrics: LegacyEnsembleMetrics = {
  coherence: 0.8,
  phaseSpread: 0.2,
  phaseSpreadEquivalentMs: 10,
  peerCouplingShare: 0.5,
  modelLatencyBudgetSeconds: 0.1,
  leaderToFollowerPhaseLagMs: null,
  sectionCoherences: null,
};
const legacyConfigFixture: LegacyEnsembleConfig = {
  musicianCount: 8,
  tempoBpm: 104,
  tempoSpreadBpm: 12,
  couplingStrength: 0.18,
  latencySeconds: 0.012,
  jitterSeconds: 0,
  topology: "all-to-all",
  repertoireTexture: "pulse",
  clickTrackStrength: 0,
};

function legacyAttemptFixture(lessonId: string, config: LegacyEnsembleConfig): LessonAttemptV1 {
  return {
    version: 1,
    lessonId,
    stage: "experiment",
    prediction: "A historical prediction.",
    runs: [{
      id: "Legacy run",
      durationSeconds: 1,
      config,
      metrics: {
        ...legacyMetrics,
        leaderToFollowerPhaseLagMs: config.topology === "leader-follower" ? 4 : null,
        sectionCoherences: config.topology === "sections" ? [0.8, 0.75] : null,
      },
    }],
  };
}

const convert = (...input: Parameters<typeof migrateLessonAttemptV1>) => {
  const migrated = migrateLessonAttemptV1(...input);
  if (!migrated) throw new Error("The record was not converted.");
  return migrated;
};

describe("legacy migration", () => {
  it.each([
    ["lock-in", "lock-in-and-order", { musicianCount: 8, tempoBpm: 104, tempoSpreadBpm: 12, couplingStrength: 0.18 }, legacyConfigFixture],
    ["latency", "delay-jitter-topology", { latencyMs: 75, jitterMs: 0, couplingStrength: 1.6, topology: "leader-follower" }, { ...legacyConfigFixture, tempoBpm: 132, tempoSpreadBpm: 5, couplingStrength: 1.6, latencySeconds: 0.075, topology: "leader-follower", repertoireTexture: "dense-rhythm" }],
    ["low-latency-route", "delay-jitter-topology", { latencyMs: 7.5, jitterMs: 2, couplingStrength: 1.25, topology: "all-to-all" }, { ...legacyConfigFixture, tempoBpm: 128, tempoSpreadBpm: 6, couplingStrength: 1.25, latencySeconds: 0.0075, jitterSeconds: 0.002, repertoireTexture: "dense-rhythm" }],
    ["diagnose-instability", "delay-jitter-topology", { latencyMs: 55, jitterMs: 26, couplingStrength: 0.55, topology: "leader-follower" }, { ...legacyConfigFixture, tempoBpm: 122, tempoSpreadBpm: 15, couplingStrength: 0.55, latencySeconds: 0.055, jitterSeconds: 0.026, topology: "leader-follower" }],
    ["click", "external-pulse-or-peer-adaptation", { clickTrackStrength: 2.1, couplingStrength: 0.25, tempoSpreadBpm: 10, tempoBpm: 116 }, { ...legacyConfigFixture, tempoBpm: 116, tempoSpreadBpm: 10, couplingStrength: 0.25, latencySeconds: 0.045, topology: "click-track", repertoireTexture: "call-response", clickTrackStrength: 2.1 }],
    ["click-or-peer-coupling", "external-pulse-or-peer-adaptation", { clickTrackStrength: 2.4, couplingStrength: 0.3, tempoSpreadBpm: 12, tempoBpm: 118 }, { ...legacyConfigFixture, tempoBpm: 118, tempoSpreadBpm: 12, couplingStrength: 0.3, latencySeconds: 0.035, jitterSeconds: 0.006, topology: "click-track", clickTrackStrength: 2.4 }],
    ["compose-with-latency", "external-pulse-or-peer-adaptation", { clickTrackStrength: 0, couplingStrength: 0.9, tempoSpreadBpm: 5, tempoBpm: 72 }, { ...legacyConfigFixture, tempoBpm: 72, tempoSpreadBpm: 5, couplingStrength: 0.9, latencySeconds: 0.12, jitterSeconds: 0.012, topology: "sections", repertoireTexture: "call-response" }],
  ] as const)("maps legacy lesson %s to %s with its historical factor projection", (
    legacyLessonId,
    lessonId,
    expectedFactors,
    config,
  ) => {
    const migrated = convert(
      legacyAttemptFixture(legacyLessonId, config as LegacyEnsembleConfig),
      testCurriculum,
      timestamp,
    );
    const trial = Object.values(migrated.attempts)[0]?.trials[0];

    expect(migrated.active.lessonId).toBe(lessonId);
    expect(Object.fromEntries(Object.entries(trial?.factors ?? {}).filter(([id]) => !id.startsWith("v1.")))).toEqual(expectedFactors);
    expect(trial?.factors).toMatchObject(Object.fromEntries(Object.entries(config).map(([id, value]) => [`v1.${id}`, value])));
    expect(trial?.provenance.method.includes("click track shown as all-to-all")).toBe(false);
    expect(trial?.protocolId).toContain(".legacy-v1");
    expect(trial?.provenance.method).toContain("ensembleCouplingLab.learning.v1");
  });

  it("uses the injected reader when a historical target is unavailable", () => {
    const readerWithoutEnsemble = {
      ...testCurriculum,
      lessonById: (domainId: string, lessonId: string) => domainId === "ensemble-dynamics"
        ? undefined
        : testCurriculum.lessonById(domainId, lessonId),
    };

    const migrated = migrateLessonAttemptV1(
      legacyAttemptFixture("lock-in", legacyConfigFixture),
      readerWithoutEnsemble,
      timestamp,
    );

    expect(migrated).toBeUndefined();
  });

  it("keeps the original condition of a click-track run that the lesson cannot show", () => {
    const config = { ...legacyConfigFixture, topology: "click-track", clickTrackStrength: 2.4 } as const;
    const trial = Object.values(convert(legacyAttemptFixture("latency", config), testCurriculum, timestamp).attempts)[0]?.trials[0];
    expect(trial?.factors).toMatchObject({ topology: "all-to-all", "v1.topology": "click-track", "v1.clickTrackStrength": 2.4 });
    expect(trial?.provenance.method).toContain("click track shown as all-to-all");
  });

  it.each(["constructor", "__proto__", "never-existed"])("does not convert a record of the unknown lesson %s", (lessonId) => {
    expect(migrateLessonAttemptV1(legacyAttemptFixture(lessonId, legacyConfigFixture), testCurriculum, timestamp)).toBeUndefined();
  });

  it("counts runs whose settings are outside today's limits", () => {
    const attempt = legacyAttemptFixture("lock-in", legacyConfigFixture);
    const runs = [...attempt.runs, { ...attempt.runs[0]!, id: "Too fast", config: { ...legacyConfigFixture, tempoBpm: 5000 } }];
    const migrated = migrateLegacyJson(JSON.stringify({ ...attempt, runs }), testCurriculum, timestamp);
    expect(migrated?.droppedRuns).toBe(1);
    expect(Object.values(migrated?.portfolio.attempts ?? {})[0]?.trials.map((trial) => trial.id)).toEqual(["Legacy run"]);
  });

  const valid = legacyAttemptFixture("lock-in", legacyConfigFixture);
  const run = valid.runs[0]!;
  it.each([
    ["another version", { ...valid, version: 2 }],
    ["an unknown stage", { ...valid, stage: "finished" }],
    ["a stage without its prediction", { ...valid, prediction: undefined }],
    ["compare with one run", { ...valid, stage: "compare" }],
    ["a run without a duration", { ...valid, runs: [{ ...run, durationSeconds: 0 }] }],
    ["an unknown topology", { ...valid, runs: [{ ...run, config: { ...run.config, topology: "ring" } }] }],
    ["a reading outside its range", { ...valid, runs: [{ ...run, metrics: { ...run.metrics, coherence: 2 } }] }],
  ])("refuses %s", (_name, record) => {
    expect(isLessonAttemptV1(valid)).toBe(true);
    expect(isLessonAttemptV1(record)).toBe(false);
    expect(migrateLegacyJson(JSON.stringify(record), testCurriculum, timestamp)).toBeUndefined();
  });

  it("pins the legacy lesson mapping", () => {
    expect(legacyLessonMapping).toEqual({
      "lock-in": "lock-in-and-order",
      latency: "delay-jitter-topology",
      "low-latency-route": "delay-jitter-topology",
      "diagnose-instability": "delay-jitter-topology",
      click: "external-pulse-or-peer-adaptation",
      "click-or-peer-coupling": "external-pulse-or-peer-adaptation",
      "compose-with-latency": "external-pulse-or-peer-adaptation",
    });
  });
});
