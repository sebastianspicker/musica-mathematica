import { describe, expect, it } from "vitest";
import type { FactorDefinition, FactorValue, ObservableRecord } from "../../curriculum/contracts";
import type { TrialSnapshotV2 } from "../portfolio/schema";
import { assessTrialComparison, changedFactorIds } from "./comparison";

const numberFactor = (id: string, label: string): FactorDefinition => ({
  id, kind: "number", label, min: 0, max: 10, step: 1, defaultValue: 1, help: "Test.",
});
const audioNumberFactor = (id: string, label: string): FactorDefinition => ({ ...numberFactor(id, label), audioSetting: "onsetSensitivity" } as FactorDefinition);
const audioSelectFactor = (id: string, label: string): FactorDefinition => ({
  id, kind: "select", label, defaultValue: "mixed", options: [{ value: "mixed", label: "Mixed" }], help: "Test.", audioSetting: "meterBias",
});
const factors = [audioNumberFactor("threshold", "Onset threshold"), audioSelectFactor("meterBias", "Candidate family"), numberFactor("other", "Other")];
const plainFactors = [numberFactor("threshold", "Onset threshold"), numberFactor("meterBias", "Candidate family"), numberFactor("other", "Other")];

function fileTrial(lessonId: string, values: Record<string, FactorValue>): TrialSnapshotV2 {
  return {
    id: "run",
    labId: "rhythm-meter",
    lessonId,
    protocolId: `rhythm-meter.${lessonId}.v1`,
    deterministic: false,
    recordedAt: "2026-08-28T10:00:00.000Z",
    factors: { threshold: 1, meterBias: 1, other: 1, ...values },
    observables: [],
    trace: [],
    provenance: { source: "file", calibration: "uncalibrated", method: "test", sampleRateHz: 44100, frameSize: 2048, hopSize: 1024, segmentId: "recording-1" },
  };
}

function modelTrial(change: Partial<TrialSnapshotV2> = {}): TrialSnapshotV2 {
  return { ...fileTrial("lesson", {}), deterministic: true, provenance: { source: "model", calibration: "uncalibrated", method: "test" }, ...change };
}
const values = (change: Record<string, FactorValue>) => ({ factors: { threshold: 1, meterBias: 1, other: 1, ...change } });
const reading = (id: string, unit: string | null, aggregation: "instantaneous" | "range"): ObservableRecord => ({ id, label: id, value: 1, unit, aggregation, claimId: "test" });

describe("assessTrialComparison", () => {
  const lesson = { id: "lesson", factors: plainFactors };
  const audio = (change: object) => ({ provenance: { ...fileTrial("lesson", {}).provenance, ...change } });
  const sameRecording = "Both runs must use the same recording. Analyze one recording twice, changing only the setting.";
  const settings = "Both recordings must use the same sample rate, frame size and hop size.";
  const versions = "These runs come from different versions of this lesson. Record two new runs to compare.";
  const changed = values({ threshold: 2 });

  it.each<[string, readonly TrialSnapshotV2[], boolean, readonly string[], string]>([
    ["no run", [], false, [], "Record two runs before comparing them."],
    ["one run", [modelTrial()], false, [], "Record two runs before comparing them."],
    ["another lesson", [modelTrial({ lessonId: "else" }), modelTrial(changed)], false, [], "Both runs must belong to this lesson."],
    ["another protocol", [modelTrial({ protocolId: "lesson.legacy-v1" }), modelTrial(changed)], false, [], "Both runs must use the same lesson protocol. Record two runs with the current protocol."],
    ["another source", [modelTrial(audio({})), modelTrial(changed)], false, [], "Both runs must use the same source."],
    ["another sample rate", [modelTrial(audio({})), modelTrial({ ...changed, ...audio({ sampleRateHz: 48000 }) })], false, [], settings],
    ["another frame size", [modelTrial(audio({})), modelTrial({ ...changed, ...audio({ frameSize: 4096 }) })], false, [], settings],
    ["another hop size", [modelTrial(audio({})), modelTrial({ ...changed, ...audio({ hopSize: 512 }) })], false, [], settings],
    ["another file", [modelTrial(audio({})), modelTrial({ ...changed, ...audio({ segmentId: "recording-2" }) })], false, [], sameRecording],
    ["files without a recording id", [modelTrial(audio({ segmentId: undefined })), modelTrial({ ...changed, ...audio({ segmentId: undefined }) })], false, [], sameRecording],
    ["two microphone recordings", [modelTrial(audio({ source: "microphone" })), modelTrial({ ...changed, ...audio({ source: "microphone", segmentId: "recording-2" }) })], false, [], sameRecording],
    ["an added reading", [modelTrial(), modelTrial({ ...changed, observables: [reading("a", null, "range")] })], false, [], versions],
    ["another unit", [modelTrial({ observables: [reading("a", "s", "range")] }), modelTrial({ ...changed, observables: [reading("a", "ms", "range")] })], false, [], versions],
    ["another way of reading", [modelTrial({ observables: [reading("a", "s", "instantaneous")] }), modelTrial({ ...changed, observables: [reading("a", "s", "range")] })], false, [], versions],
    ["nothing changed", [modelTrial(), modelTrial()], false, [], "Change one setting before recording the next run."],
    ["one factor changed", [modelTrial({ observables: [reading("a", "s", "range")] }), modelTrial({ ...changed, observables: [{ ...reading("a", "s", "range"), value: 2, label: "New label" }] })], true, ["threshold"], "Controlled comparison ready: only Onset threshold changed."],
    ["two factors changed", [modelTrial(), modelTrial(values({ threshold: 2, other: 2 }))], false, ["threshold", "other"], "For a controlled comparison, change one setting only. Changed: Onset threshold, Other."],
    ["a factor the lesson does not define changed too", [modelTrial(values({ swing: 1 })), modelTrial(values({ threshold: 2, swing: 2 }))], false, ["threshold", "swing"], "For a controlled comparison, change one setting only. Changed: Onset threshold, swing."],
    ["kept settings of an older record changed too", [modelTrial(values({ "v1.tempoBpm": 1 })), modelTrial(values({ threshold: 2, "v1.tempoBpm": 2 }))], true, ["threshold"], "Controlled comparison ready: only Onset threshold changed."],
  ])("judges %s", (_name, trials, valid, changedFactorIds, reason) => {
    expect(assessTrialComparison(lesson, trials)).toEqual({ valid, changedFactorIds, reason });
  });

  it("compares the latest two runs only", () => {
    expect(assessTrialComparison(lesson, [modelTrial(values({ other: 2 })), modelTrial(), modelTrial(changed)]).valid).toBe(true);
  });
});

describe("assessTrialComparison audio policy", () => {
  const onset = { id: "recorded-onset-hypotheses", factors };

  it("accepts a file comparison that changes only the onset threshold", () => {
    expect(assessTrialComparison(onset, [
      fileTrial(onset.id, {}),
      fileTrial(onset.id, { threshold: 2 }),
    ])).toEqual({
      valid: true,
      changedFactorIds: ["threshold"],
      reason: "Controlled comparison ready: only Onset threshold changed.",
    });
  });

  it("does not name a fixed run label when no factor changed", () => {
    const result = assessTrialComparison(onset, [fileTrial(onset.id, {}), fileTrial(onset.id, {})]);
    expect(result.reason).toBe("Change one setting before recording the next run.");
  });

  it("rejects a file comparison that changes only another factor", () => {
    expect(assessTrialComparison(onset, [
      fileTrial(onset.id, {}),
      fileTrial(onset.id, { other: 2 }),
    ])).toEqual({
      valid: false,
      changedFactorIds: ["other"],
      reason: "With a recording, change only Onset threshold or Candidate family between two runs.",
    });
  });

  it("does not compare recordings in any other lesson", () => {
    const other = { id: "autocorrelation-spectrum-meter", factors: plainFactors };

    expect(assessTrialComparison(other, [
      fileTrial(other.id, {}),
      fileTrial(other.id, { threshold: 2 }),
    ])).toEqual({
      valid: false,
      changedFactorIds: ["threshold"],
      reason: "In this lesson a recording is described, not compared. Use the model to compare two runs.",
    });
  });
});

describe("changedFactorIds", () => {
  it("reports changed ids among the supplied ids, with a numeric tolerance and absent values", () => {
    expect(changedFactorIds(
      ["a", "b", "c", "d", "e"],
      { a: 1, b: 1, c: "x", d: true },
      { a: 1 + 1e-12, b: 1.001, c: "y", d: true, e: 2 },
    )).toEqual(["b", "c", "e"]);
  });
});
