import { afterAll, bench, describe } from "vitest";
import { analyzeAudioSelection } from "./analysis";
import { analyzeSpectrumWithFftJs } from "./fftJsAdapter";

const FRAME_SIZES = [2_048, 4_096] as const;
const BATCH_SIZE = 128;
const measurements = new Map<number, number[]>();

function fixture(size: number): Float32Array {
  return Float32Array.from({ length: size }, (_, index) => (
    0.45 * Math.sin(2 * Math.PI * 17 * index / size)
    + 0.2 * Math.sin(2 * Math.PI * 43 * index / size)
  ));
}

function percentile(sorted: readonly number[], fraction: number): number {
  return sorted[Math.ceil(sorted.length * fraction) - 1] ?? 0;
}

describe("warmed spectrum analysis", () => {
  for (const frameSize of FRAME_SIZES) {
    const samples = fixture(frameSize);
    const durations: number[] = [];
    measurements.set(frameSize, durations);

    bench(`FFT/Hann ${frameSize}`, () => {
      const started = performance.now();
      for (let iteration = 0; iteration < BATCH_SIZE; iteration += 1) {
        analyzeSpectrumWithFftJs(samples, 48_000);
      }
      durations.push((performance.now() - started) / BATCH_SIZE);
    }, {
      iterations: 15,
      time: 0,
      warmupIterations: 3,
      warmupTime: 0,
    });
  }
});

afterAll(() => {
  for (const frameSize of FRAME_SIZES) {
    // Tinybench also invokes the callback during calibration and warmup.
    const sorted = (measurements.get(frameSize) ?? []).slice(-15).sort((left, right) => left - right);
    console.info(JSON.stringify({
      benchmark: "warmed-spectrum-analysis",
      frameSize,
      batchSize: BATCH_SIZE,
      samples: sorted.length,
      medianMillisecondsPerFrame: percentile(sorted, 0.5),
      p95MillisecondsPerFrame: percentile(sorted, 0.95),
    }));
  }
  console.info(JSON.stringify(thirtySecondPayloadEvidence()));
});

function thirtySecondPayloadEvidence() {
  const sampleRateHz = 44_100;
  const selection = fixture(30 * sampleRateHz);
  const started = performance.now();
  const summary = analyzeAudioSelection(selection, sampleRateHz, analyzeSpectrumWithFftJs);
  return {
    benchmark: "thirty-second-selection",
    frameCount: summary.frameCount,
    analysisMilliseconds: Math.round(performance.now() - started),
    compactJsonBytes: new TextEncoder().encode(JSON.stringify(summary)).byteLength,
  };
}
