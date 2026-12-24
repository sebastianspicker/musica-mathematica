import { beforeAll, describe, expect, it } from "vitest";
import { analyzeAudioSelection, SelectionCollector, type AudioSelectionSummary, type FrameAnalysis } from "../../audio/analysis/analysis";
import { analyzeSpectrumWithFftJs } from "../../audio/analysis/fftJsAdapter";
import { clicks, mix, noise, partials, signalRateHz } from "../../audio/analysis/signals.test-helper";
import { curriculumRegistry } from "../../curriculum/catalog";
import { assertEvaluationOutput, defaultFactorsFor, type EvaluationOutput, type LessonDefinition } from "../../curriculum/contracts";
import { claimById } from "../../curriculum/evidence";
import { capTrace } from "../../learning/portfolio/validate";
import { localAudioToEvaluation, type AudioSegment } from "./mapAudioEvaluation";

const audioLessons = curriculumRegistry.catalog.flatMap(({ lessons }) => lessons).filter(({ inputModes }) => inputModes.includes("file"));
const withFactor = (setting: string): LessonDefinition => audioLessons.find(({ factors }) => factors.some((factor) => "audioSetting" in factor && factor.audioSetting === setting))!;
const onsetLesson = withFactor("onsetSensitivity");
const factorId = (setting: string): string => onsetLesson.factors.find((factor) => "audioSetting" in factor && factor.audioSetting === setting)!.id;

let music: AudioSelectionSummary;
let lastFrame: FrameAnalysis;

beforeAll(() => {
  const chord = mix(...[0, 4, 7].map((interval) => partials([1, 0.5, 0.33], 261.63 * 2 ** (interval / 12), 6, 0.02)));
  music = analyzeAudioSelection(mix(clicks(120, 6, { accent: 2.5 }), chord), signalRateHz, analyzeSpectrumWithFftJs);
  lastFrame = new SelectionCollector(signalRateHz, 2048, analyzeSpectrumWithFftJs)
    .add({ sequence: 0, startSample: 0, sampleRateHz: signalRateHz, samples: chord.slice(0, 2048), droppedBefore: 0 });
});

function segment(overrides: Partial<AudioSegment> = {}): AudioSegment {
  return { source: "file", segmentId: "3f0c0f3e-0000-4000-8000-000000000001", summary: music, droppedFrames: 0, ...overrides };
}

function evaluate(audio = segment(), lesson = onsetLesson, changes: Record<string, number | string> = {}): EvaluationOutput {
  return localAudioToEvaluation(audio, { lesson, factors: { ...defaultFactorsFor(lesson), ...changes } });
}

const reading = (evaluation: EvaluationOutput, id: string) => evaluation.observables.find((observable) => observable.id === id);

describe("local audio results", () => {
  it.each(["file", "microphone"] as const)("supplies every key reading of every audio lesson from the %s", (source) => {
    expect(audioLessons.length).toBeGreaterThan(0);
    for (const lesson of audioLessons) {
      const evaluation = evaluate(segment({ source }), lesson);
      assertEvaluationOutput(evaluation);
      for (const id of [...lesson.keyObservableIds, "onsetCount", "tempo1", "chord1", "gap", "centroidRange", "brightestAt"]) {
        expect(reading(evaluation, id), `${lesson.id}: ${id}`).toBeDefined();
      }
    }
  });

  it("uses numbers for single readings and one text per ranked candidate", () => {
    const evaluation = evaluate();
    expect(reading(evaluation, "onsetCount")).toMatchObject({ value: expect.any(Number), precision: 0, claimId: "hypothesis.transcription" });
    expect(reading(evaluation, "tempo1")?.value).toMatch(/^\d+\.\d BPM \(\d\.\d\d\)$/);
    expect(reading(evaluation, "chord1")).toMatchObject({ label: "Chord candidate 1 (template match)", value: expect.stringMatching(/^C major \(\d\.\d\d\)$/) });
    expect(reading(evaluation, "gap")?.value).toEqual(expect.any(Number));
    expect(reading(evaluation, "brightestAt")).toMatchObject({ value: expect.any(Number), unit: "s" });
  });

  it("applies a changed threshold to the same segment", () => {
    const id = factorId("onsetSensitivity");
    const [lenient, strict] = [0.05, 0.95].map((threshold) => evaluate(segment(), onsetLesson, { [id]: threshold }));
    expect(Number(reading(strict, "onsetCount")?.value)).toBeLessThan(Number(reading(lenient, "onsetCount")?.value));
    expect(strict.provenance.segmentId).toBe(lenient.provenance.segmentId);
    expect(strict.provenance.segmentId).toBeDefined();
    expect(strict.provenance.method).toContain("onset threshold 0.95");
  });

  it("ranks only the metres of the chosen family, and a bar of 6 in one family only", () => {
    const id = factorId("meterBias");
    const metres = (family: string) => evaluate(segment(), onsetLesson, { [id]: family }).observables
      .filter((observable) => observable.id.startsWith("meter")).map(({ value }) => String(value));
    expect(metres("mixed")[0]).toContain("4 beats");
    expect(metres("duple").join()).not.toMatch(/[36] beats/);
    expect(metres("triple").join()).not.toMatch(/[24] beats/);
  });

  it("keeps the whole drawing in a stored run", () => {
    const strength = Array.from({ length: 1_290 }, (_, index) => index === 777 ? 9 : 1);
    const long: AudioSelectionSummary = {
      ...music,
      waveform: Array.from({ length: 64 }, (_, index) => ({ startSample: index, endSampleExclusive: index + 1, minimum: -1, maximum: 1, rms: 1 })),
      onsetSeries: { ...music.onsetSeries, strength, ratio: strength.map(() => 0), accent: strength },
    };
    for (const lesson of audioLessons) {
      const { trace } = evaluate(segment({ summary: long }), lesson);
      expect(trace.length).toBeGreaterThan(0);
      expect(capTrace(trace)).toEqual(trace);
    }
    const strongest = evaluate(segment({ summary: long })).trace.filter(({ series, y }) => series === "Onset strength" && y === 1);
    expect(strongest).toHaveLength(1);
    expect(strongest[0].x).toBeCloseTo((777 * 1_024 + 1_024) / signalRateHz, 6);
  });

  it("draws the brightness over time where the lesson reads it", () => {
    const lesson = audioLessons.find(({ keyObservableIds }) => keyObservableIds.some((id) => id === "centroidRange" || id === "brightestAt"))!;
    expect(new Set(evaluate(segment(), lesson).trace.map(({ series }) => series))).toEqual(new Set(["Spectral centroid (kHz)", "Level (loudest = 1)"]));
  });

  it("marks a preview as unfinished and gives it no segment id", () => {
    const preview = localAudioToEvaluation({ frame: lastFrame, summary: music, droppedFrames: 5 }, { lesson: onsetLesson, factors: defaultFactorsFor(onsetLesson) });
    assertEvaluationOutput(preview);
    expect(preview.headline).toBe("Recording now");
    expect(preview.provenance).toMatchObject({ source: "microphone", droppedFrames: 5 });
    expect(preview.provenance.segmentId).toBeUndefined();
  });

  it("prints no infinite numbers and cites only known claims, also for silent stretches", () => {
    const quiet = analyzeAudioSelection(noise(0.3, 0.0001).fill(0, 2048), signalRateHz, analyzeSpectrumWithFftJs);
    for (const lesson of audioLessons) {
      for (const summary of [music, quiet]) {
        const evaluation = evaluate(segment({ summary }), lesson);
        assertEvaluationOutput(evaluation);
        for (const observable of evaluation.observables) expect(claimById(observable.claimId), observable.id).toBeDefined();
      }
    }
    expect(reading(evaluate(segment({ summary: quiet })), "noiseFloor")?.value).toBe("digital silence");
  });
});
