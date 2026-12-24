import { describe, expect, it } from "vitest";
import { nextRunIndex, recordTrial, runLabel, updateAttempt } from "./aggregate";
import { testCurriculum } from "./curriculumFixture.test-helper";
import { applyPortfolioImport, defaultImportSelection, planPortfolioImport, readPortfolioFile } from "./import";
import { exportPortfolioJson } from "./repository";
import { maximumRawPortfolioJsonBytes, maximumResponseCodePoints, type LearningPortfolioV2, type LessonAttemptV2, type TrialSnapshotV2 } from "./schema";

const now = "2026-12-24T10:00:00.000Z";
const key = "phase-proportion:from-bpm-to-period";
const otherKey = "ensemble-dynamics:lock-in-and-order";

function run(id: string, bpm = 90, recordedAt = "2026-08-28T10:00:00.000Z"): TrialSnapshotV2 {
  return {
    id, labId: "phase-proportion", lessonId: "from-bpm-to-period", protocolId: "phase-proportion.from-bpm-to-period.v1", deterministic: true,
    recordedAt, factors: { bpm, beatsPerBar: 4 }, observables: [], trace: [],
    provenance: { source: "model", calibration: "uncalibrated", method: "test" },
  };
}
const attempt = (change: Partial<LessonAttemptV2> = {}): LessonAttemptV2 => ({
  version: 2, labId: "phase-proportion", lessonId: "from-bpm-to-period", stage: "compare", prediction: "The period halves.",
  trials: [run("Run A"), run("Run B", 120)], updatedAt: "2026-08-28T10:00:00.000Z", ...change,
});
const orient = attempt({ stage: "orient", prediction: undefined, trials: [] });
const other: LessonAttemptV2 = { ...orient, labId: "ensemble-dynamics", lessonId: "lock-in-and-order", stage: "predict", prediction: "They lock." };
const portfolio = (...attempts: LessonAttemptV2[]): LearningPortfolioV2 => ({
  version: 2, active: { labId: "phase-proportion", lessonId: "from-bpm-to-period" },
  attempts: Object.fromEntries(attempts.map((item) => [`${item.labId}:${item.lessonId}`, item])),
});
const read = (value: unknown) => readPortfolioFile(typeof value === "string" ? value : JSON.stringify(value), testCurriculum, now);
const ready = (value: unknown) => {
  const file = read(value);
  if (file.status !== "ready") throw new Error(`Rejected: ${file.reason}`);
  return file;
};

describe("reading a portfolio file", () => {
  it("restores an export completely into an empty portfolio, and finds nothing new the second time", () => {
    const source = portfolio(attempt(), other);
    const file = ready(exportPortfolioJson(source, testCurriculum)?.json);
    expect(file).toEqual({ status: "ready", source: "v2", portfolio: source, issues: [] });
    const empty = { ...portfolio(), active: { labId: "ensemble-dynamics" as const, lessonId: "lock-in-and-order" } };
    const changes = planPortfolioImport(empty, file.portfolio);
    expect(changes.map(({ kind }) => kind)).toEqual(["add", "add"]);
    const imported = applyPortfolioImport(empty, file.portfolio, defaultImportSelection(changes), testCurriculum);
    expect(imported).toEqual({ ...source, active: empty.active });
    expect(planPortfolioImport(imported, file.portfolio).map(({ kind }) => kind)).toEqual(["same", "same"]);
  });

  it.each([
    ["", "empty"], [" \n", "empty"], ["{", "not-json"], ["[]", "not-a-portfolio"], ["null", "not-a-portfolio"], ["7", "not-a-portfolio"],
    [{ version: 3 }, "newer-version"], [{ version: 2 }, "not-a-portfolio"], [{ name: "else" }, "not-a-portfolio"],
    [{ version: 1, lessonId: "latency" }, "old-record-unreadable"],
    [{ version: 1, lessonId: "latency", stage: "orient", runs: [] }, "no-lessons"],
    [portfolio(orient), "no-lessons"], [portfolio(), "no-lessons"],
    [portfolio({ ...attempt(), lessonId: "added-later" }), "nothing-readable"],
    ["x".repeat(maximumRawPortfolioJsonBytes + 1), "too-large"],
  ])("refuses unusable content (%#)", (value, reason) => {
    expect(read(value)).toEqual({ status: "rejected", reason });
  });

  it("converts the indented file of the older ensemble record", () => {
    const file = ready(JSON.stringify({ version: 1, lessonId: "lock-in", stage: "predict", prediction: "They lock.", runs: [] }, null, 2));
    expect(file).toMatchObject({ source: "v1", issues: [], portfolio: { attempts: { [otherKey]: { prediction: "They lock." } } } });
  });

  it("counts what it leaves out or shortens", () => {
    const file = ready({ ...portfolio(), attempts: {
      a: { ...attempt(), lessonId: "added-later" }, b: { ...attempt(), labId: "<script>" }, c: "text", d: { ...other, updatedAt: "never" },
      e: attempt({ prediction: "x".repeat(maximumResponseCodePoints + 1), trials: [...Array.from({ length: 13 }, (_, index) => run(`Run ${index}`)), run("Too fast", 1001)] }),
    } });
    expect(file.issues).toEqual([
      { kind: "unknown-lesson", count: 2 },
      { kind: "unreadable-lesson", count: 2 },
      { kind: "fewer-runs", count: 2, labId: "phase-proportion", lessonId: "from-bpm-to-period" },
      { kind: "shortened-text", count: 1, labId: "phase-proportion", lessonId: "from-bpm-to-period" },
    ]);
    expect(file.portfolio.attempts[key]?.trials).toHaveLength(12);
  });

  it("survives hostile content without changing anything outside", () => {
    const text = JSON.stringify(attempt());
    const nested = `${"[".repeat(100_000)}${"]".repeat(100_000)}`;
    const hostile = `{"version":2,"active":{},"attempts":{"__proto__":{"polluted":true},"constructor":${nested},"a":${JSON.stringify(orient)},"b":${text.replace('"factors":{', '"factors":{"__proto__":{"polluted":true},')},"c":${text.replace(/"updatedAt":"[^"]*"/, `"updatedAt":"${"2".repeat(5_000_000)}"`).replace("from-bpm-to-period", "x")}}}`;
    const file = ready(hostile);
    expect(Object.keys(file.portfolio.attempts)).toEqual([key]);
    expect(file.portfolio.attempts[key]).toEqual(attempt());
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });
});

describe("planning an import", () => {
  const kind = (here: LessonAttemptV2 | undefined, incoming: LessonAttemptV2, pristine?: LearningPortfolioV2) =>
    planPortfolioImport(here ? portfolio(here) : portfolio(), portfolio(incoming), pristine)[0]?.kind;
  const longer = attempt({ trials: [...attempt().trials, run("Run 3", 150)] });

  it("recognises what would be lost here", () => {
    expect(kind(undefined, attempt())).toBe("add");
    expect(kind({ ...orient, updatedAt: "2099-01-01T00:00:00.000Z" }, attempt())).toBe("add");
    expect(kind(attempt(), attempt())).toBe("same");
    expect(kind(attempt(), longer)).toBe("continues");
    expect(kind(longer, attempt())).toBe("conflict");
    expect(kind(attempt(), { ...longer, prediction: "No change." })).toBe("conflict");
    expect(kind(attempt(), attempt({ updatedAt: "2099-01-01T00:00:00.000Z" }))).toBe("continues");
  });

  it("does not take the demo example for the learner's work", () => {
    const example = portfolio(longer);
    expect(kind(longer, attempt(), example)).toBe("add");
    expect(kind({ ...longer, explanation: "Mine." }, attempt(), example)).toBe("conflict");
  });

  it("never selects a conflict by itself, and leaves every unselected lesson alone", () => {
    const here = portfolio(longer);
    const incoming = portfolio(attempt(), other);
    const changes = planPortfolioImport(here, incoming);
    expect([...defaultImportSelection(changes)]).toEqual([otherKey]);
    expect(applyPortfolioImport(here, incoming, new Set([otherKey]), testCurriculum)).toEqual(portfolio(longer, other));
    expect(applyPortfolioImport(here, incoming, new Set([key]), testCurriculum)).toEqual(portfolio(attempt()));
  });

  it("records after imported runs that carry future times", () => {
    const future = attempt({ stage: "experiment", trials: Array.from({ length: 12 }, (_, index) => run(runLabel(index), 90, "2099-01-01T00:00:00.000Z")) });
    const imported = applyPortfolioImport(portfolio(), ready(portfolio(future)).portfolio, new Set([key]), testCurriculum);
    const trials = imported.attempts[key]!.trials;
    const next = updateAttempt(testCurriculum, imported, recordTrial(testCurriculum, imported.attempts[key]!, run(runLabel(nextRunIndex(trials)), 200, now)));
    expect(next.attempts[key]?.trials.at(-1)).toMatchObject({ id: "Run 13", factors: { bpm: 200 } });
  });
});
