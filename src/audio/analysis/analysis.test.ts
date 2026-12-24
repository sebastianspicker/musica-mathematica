/** Public pure-analysis boundary characterization. */
import { describe, expect, it } from "vitest";
import { analyzeAudioSelection, analyzeOnsetSeries, SelectionCollector } from "./analysis";
import { analyzeSpectrumWithFftJs } from "./fftJsAdapter";
import { rankTempoHypotheses } from "./hypotheses";
import type { Spectrum } from "./spectrum";

describe("bounded selection analysis", () => {
  it("summarizes levels, onsets, and tempo of a generated selection", () => {
    const sampleRateHz = 4_096;
    const samples = new Float32Array(sampleRateHz * 8);
    for (let sample = sampleRateHz; sample < samples.length; sample += sampleRateHz) samples[sample] = 0.8;

    const result = analyzeAudioSelection(samples, sampleRateHz, analyzeSpectrumWithFftJs);

    expect(result).toMatchObject({
      calibration: "uncalibrated",
      sampleRateHz,
      frameSize: 2_048,
      hopSize: 1_024,
      durationSeconds: 8,
      frameCount: 31,
    });
    expect(result.waveform.length).toBeLessThanOrEqual(64);
    expect(result.onsetSeries.strength).toHaveLength(31);
    const temporal = analyzeOnsetSeries(result.onsetSeries);
    expect(temporal.onsetTimesSeconds).toHaveLength(7);
    // A beat is only four frames long at this low rate, so the tempo is coarse.
    expect(Math.abs(temporal.tempoHypotheses[0].bpm / 60 - 1)).toBeLessThan(0.02);
  });

  it("enforces the published selection and frame bounds", () => {
    expect(() => analyzeAudioSelection(new Float32Array(1_024), 48_000, analyzeSpectrumWithFftJs)).toThrow("at least 2048");
    expect(() => analyzeAudioSelection(new Float32Array(31 * 2_048), 2_048, analyzeSpectrumWithFftJs)).toThrow("at most 30 seconds");
  });

  it("reports a pitch that was played, not the average of two notes", () => {
    const sampleRateHz = 8_192;
    const tone = (hz: number) => Array.from({ length: sampleRateHz }, (_, index) => 0.5 * Math.sin(2 * Math.PI * hz * index / sampleRateHz));
    const twoNotes = Float32Array.from([...tone(261.63), ...tone(392)]);

    const { pitchHz } = analyzeAudioSelection(twoNotes, sampleRateHz, analyzeSpectrumWithFftJs).means;

    expect([261.63, 392].some((hz) => Math.abs((pitchHz ?? 0) / hz - 1) < 0.02)).toBe(true);
  });

  it("represents silence and pitched signals without inventing a pitch for silence", () => {
    const sampleRateHz = 8_192;
    const silence = new Float32Array(sampleRateHz);
    const pitched = Float32Array.from({ length: sampleRateHz }, (_, index) => (
      0.5 * Math.sin(2 * Math.PI * 220 * index / sampleRateHz)
    ));

    const silenceSummary = analyzeAudioSelection(silence, sampleRateHz, analyzeSpectrumWithFftJs);
    const pitchSummary = analyzeAudioSelection(pitched, sampleRateHz, analyzeSpectrumWithFftJs);

    expect(silenceSummary.means.pitchHz).toBeNull();
    expect(silenceSummary.means.levelDbfs).toBeNull();
    expect(pitchSummary.means.pitchHz).toBeCloseTo(220, 0);
  });

  it("leaves the place of missing frames empty and compares nothing across the gap", () => {
    const sampleRateHz = 8_192;
    const collector = new SelectionCollector(sampleRateHz, 2_048, analyzeSpectrumWithFftJs);
    const loud = Float32Array.from({ length: 2_048 }, (_, index) => 0.5 * Math.sin(2 * Math.PI * 220 * index / sampleRateHz));
    for (const [sequence, samples] of [[0, new Float32Array(2_048)], [1, new Float32Array(2_048)], [4, loud]] as const) {
      collector.add({ sequence, startSample: sequence * 1_024, sampleRateHz, samples, droppedBefore: 0 });
    }
    const { durationSeconds, frameCount, onsetSeries } = collector.summary();
    expect(onsetSeries.strength).toEqual([0, 0, 0, 0, 0]);
    expect(frameCount).toBe(3);
    expect(durationSeconds).toBe((4 * 1_024 + 2_048) / sampleRateHz);
  });

  it("keeps the summary of 30 seconds small", () => {
    const frames = Math.floor((30 * 44_100 - 2_048) / 1_024) + 1;
    const collector = new SelectionCollector(44_100, 2_048, () => flatSpectrum);
    const samples = Float32Array.from({ length: 2_048 }, (_, index) => 0.5 * Math.sin(index / 5));
    for (let sequence = 0; sequence < frames; sequence += 1) {
      collector.add({ sequence, startSample: sequence * 1_024, sampleRateHz: 44_100, samples, droppedBefore: 0 });
    }
    const summary = collector.summary();
    expect(summary.waveform.length).toBeLessThanOrEqual(64);
    expect(summary.centroidSeries.length).toBeLessThanOrEqual(128);
    expect(summary.rmsSeries.length).toBeLessThanOrEqual(128);
    expect(new TextEncoder().encode(JSON.stringify(summary)).byteLength).toBeLessThan(160 * 1_024);
  });
});

describe("tempo candidates at the ends of the range", () => {
  it("keeps a peak at the shortest lag even when the longest lag scores higher", () => {
    // Hop and rate put lag 11 at 235 BPM, the first lag inside the range.
    const accents = Array.from({ length: 80 }, (_, index) => index % 11 === 0 ? 1 : 0);
    const [first] = rankTempoHypotheses(accents, 44_100, 1_024, { limit: 10 }).filter(({ lagFrames }) => Math.round(lagFrames) === 11);
    expect(first?.bpm).toBeGreaterThan(230);
  });

  it("does not call a slope at the edge a peak", () => {
    const accents = Array.from({ length: 80 }, (_, index) => index);
    expect(rankTempoHypotheses(accents, 44_100, 1_024)).toEqual([]);
  });
});

const flatSpectrum: Spectrum = {
  fftSize: 4,
  sampleRateHz: 44_100,
  binWidthHz: 11_025,
  frequenciesHz: Float64Array.of(0, 11_025, 22_050),
  magnitudes: Float64Array.of(0.1, 0.123456789, 0.1),
  powers: Float64Array.of(0.01, 0.015, 0.01),
};
