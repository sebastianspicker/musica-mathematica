import {
  AUDIO_ANALYSIS_LIMITS,
  assertSupportedFrameSize,
  sampleRateValidationError,
  selectionDurationValidationError,
  type AudioFrame,
} from "./contracts";
import {
  analyzeLevel,
  blockLevelsDbfs,
  chromaFromSpectrum,
  noteChromaFromSpectrum,
  envelopePoint,
  estimatePitchYin,
  noPitchEstimate,
  noiseFloorDbfs,
  periodicity,
  reduceEnvelope,
  spectralCentroidHz,
  spectralFlatness,
  spectralRolloffHz,
  type LevelFeatures,
  type PitchEstimate,
  type WaveformEnvelopePoint,
} from "./features";
import { detectOnsets, onsetChange, type OnsetChange, type OnsetSeries } from "./flux";
import {
  rankChordHypotheses,
  rankMeterHypotheses,
  rankTempoHypotheses,
  type ChordHypothesis,
  type MeterHypothesis,
  type TempoHypothesis,
} from "./hypotheses";
import type { Spectrum, SpectrumAnalyzer } from "./spectrum";

export type FrameAnalysis = Readonly<{
  sequence: number;
  startSeconds: number;
  droppedBefore: number;
  calibration: "uncalibrated";
  level: LevelFeatures;
  spectrum: Spectrum;
  spectral: Readonly<{
    centroidHz: number;
    flatness: number;
    rolloffHz: number;
    periodicity: number | null;
  }>;
  pitch: PitchEstimate;
}>;

export type TimedValue = Readonly<{ timeSeconds: number; value: number }>;

/** Means over the sounding frames only; null when no frame sounds. */
export type AudioSelectionFeatureMeans = Readonly<{
  /** Averaged as power, then converted to dBFS. */
  levelDbfs: number | null;
  spectralCentroidHz: number | null;
  spectralFlatness: number | null;
  spectralRolloffHz: number | null;
  /** Over frames with a pitch. */
  periodicity: number | null;
  /** Lower median of per-frame pitch, so the value occurred in the audio (a mean of two notes would not). */
  pitchHz: number | null;
}>;

/** Everything kept about a file range or a microphone capture: numbers, never the audio. */
export type AudioSelectionSummary = Readonly<{
  calibration: "uncalibrated";
  sampleRateHz: number;
  frameSize: 2048 | 4096;
  hopSize: number;
  durationSeconds: number;
  frameCount: number;
  /** Frames at or above the silence limit of -60 dBFS. */
  soundingFrameCount: number;
  means: AudioSelectionFeatureMeans;
  clippedSampleRatio: number;
  waveform: readonly WaveformEnvelopePoint[];
  estimatedNoiseFloorDbfs: number;
  onsetSeries: OnsetSeries;
  centroidSeries: readonly TimedValue[];
  rmsSeries: readonly TimedValue[];
  /** Highest minus lowest centroid among the frames that are loud enough to judge. */
  centroidRangeHz: number | null;
  /** Time of the highest centroid among the same frames. */
  brightestAtSeconds: number | null;
  /** Empty when the audio is shorter than one chord frame or silent. */
  chordHypotheses: readonly ChordHypothesis[];
}>;

export type TemporalSettings = Readonly<{
  /** Share of the strongest onset strength that an onset must reach. */
  onsetThreshold?: number;
  /** Bar lengths to rank, in beats. */
  meterCandidates?: readonly number[];
}>;

export type TemporalHypotheses = Readonly<{
  onsetTimesSeconds: readonly number[];
  tempoHypotheses: readonly TempoHypothesis[];
  meterHypotheses: readonly MeterHypothesis[];
}>;

export function analyzeAudioFrame(frame: AudioFrame, analyzeSpectrum: SpectrumAnalyzer): FrameAnalysis {
  if (frame.samples.length === 0) throw new RangeError("audio frame must contain samples");
  if (!Number.isFinite(frame.sampleRateHz) || frame.sampleRateHz <= 0) {
    throw new RangeError("frame.sampleRateHz must be positive and finite");
  }
  if (!Number.isSafeInteger(frame.startSample) || frame.startSample < 0) {
    throw new RangeError("frame.startSample must be a non-negative safe integer");
  }
  const level = analyzeLevel(frame.samples);
  const spectrum = analyzeSpectrum(frame.samples, frame.sampleRateHz);
  // Hum far below the silence limit is perfectly periodic, but nobody played it.
  const pitch = level.silent ? noPitchEstimate() : estimatePitchYin(frame.samples, frame.sampleRateHz);
  return Object.freeze({
    sequence: frame.sequence,
    startSeconds: frame.startSample / frame.sampleRateHz,
    droppedBefore: frame.droppedBefore,
    calibration: "uncalibrated",
    level,
    spectrum,
    spectral: Object.freeze({
      centroidHz: spectralCentroidHz(spectrum),
      flatness: spectralFlatness(spectrum),
      rolloffHz: spectralRolloffHz(spectrum),
      periodicity: periodicity(frame.samples, pitch.periodSamples),
    }),
    pitch,
  });
}

/**
 * Deterministic offline analysis for an already bounded, mono selection.
 * The caller supplies the FFT boundary, which keeps this pure and testable.
 * Browser callers must run this function in the analysis worker, never on the
 * UI thread.
 */
export function analyzeAudioSelection(
  samples: Float32Array,
  sampleRateHz: number,
  analyzeSpectrum: SpectrumAnalyzer,
  frameSize: 2048 | 4096 = 2048,
): AudioSelectionSummary {
  const sampleRateError = sampleRateValidationError(sampleRateHz);
  if (sampleRateError) throw sampleRateError;
  assertSupportedFrameSize(frameSize);
  const durationError = selectionDurationValidationError(samples.length, sampleRateHz);
  if (durationError) throw durationError;
  if (samples.length < frameSize) {
    throw new RangeError(`audio selection must contain at least ${frameSize} samples`);
  }
  const collector = new SelectionCollector(sampleRateHz, frameSize, analyzeSpectrum);
  for (let sequence = 0; sequence * collector.hopSize + frameSize <= samples.length; sequence += 1) {
    const startSample = sequence * collector.hopSize;
    collector.add({
      sequence,
      startSample,
      sampleRateHz,
      samples: samples.subarray(startSample, startSample + frameSize),
      droppedBefore: 0,
    });
  }
  return collector.summary();
}

/** Onset, tempo, and metre step. It needs only the series, so a changed setting does not need the audio again. */
export function analyzeOnsetSeries(series: OnsetSeries, settings: TemporalSettings = {}): TemporalHypotheses {
  // Any sound repeats itself a little, so a tempo needs onsets, however strict the learner's own threshold is.
  const hasBeats = detectOnsets(series, weakestOnsetThreshold).length >= minimumOnsetsForTempo;
  const tempoHypotheses = hasBeats ? rankTempoHypotheses(series.accent, series.sampleRateHz, series.hopSize) : [];
  const beat = tempoHypotheses.at(0);
  return Object.freeze({
    onsetTimesSeconds: Object.freeze(detectOnsets(series, settings.onsetThreshold)),
    tempoHypotheses: Object.freeze(tempoHypotheses),
    meterHypotheses: Object.freeze(beat ? rankMeterHypotheses(series.accent, beat.lagFrames, settings.meterCandidates) : []),
  });
}

const minimumOnsetsForTempo = 3;
const weakestOnsetThreshold = 0.05;

const maximumEnvelopePoints = 64;
/** Timbre and pitch are read from frames at most 30 dB below the loudest one. */
const quietestClearRatio = 10 ** (-30 / 20);
const maximumSeriesPoints = 128;
/** A semitone near C2 is about 4 Hz wide, so chords need a longer window than the other features. */
const chordFrameSize = 8192;

const noOnsetChange: OnsetChange = Object.freeze({ strength: 0, ratio: 0, accent: 0 });

type FrameScalars = Readonly<{
  timeSeconds: number;
  rms: number;
  silent: boolean;
  centroidHz: number;
  flatness: number;
  rolloffHz: number;
  periodicity: number | null;
  pitchHz: number | null;
}>;

/** Collects the features of successive half-overlapping frames, from a file or from the microphone. */
export class SelectionCollector {
  readonly hopSize: number;
  private readonly sampleRateHz: number;
  private readonly frameSize: 2048 | 4096;
  private readonly analyzeSpectrum: SpectrumAnalyzer;
  private readonly frames: FrameScalars[] = [];
  private readonly strength: number[] = [];
  private readonly ratio: number[] = [];
  private readonly accent: number[] = [];
  private readonly envelope: WaveformEnvelopePoint[] = [];
  private readonly blockLevels: number[] = [];
  private readonly chordWindow = new Float32Array(chordFrameSize);
  private chordWindowFill = 0;
  private readonly chroma = new Float64Array(12);
  private readonly noteChroma = new Float64Array(12);
  private chordFrameCount = 0;
  private previousMagnitudes: Float64Array | undefined;
  private earlierMagnitudes: Float64Array | undefined;
  private endSample = 0;
  private sampleCount = 0;
  private clippedSamples = 0;

  constructor(sampleRateHz: number, frameSize: 2048 | 4096, analyzeSpectrum: SpectrumAnalyzer) {
    this.sampleRateHz = sampleRateHz;
    this.frameSize = frameSize;
    this.hopSize = Math.round(frameSize * (1 - AUDIO_ANALYSIS_LIMITS.overlapRatio));
    this.analyzeSpectrum = analyzeSpectrum;
  }

  add(frame: AudioFrame): FrameAnalysis {
    const result = analyzeAudioFrame(frame, this.analyzeSpectrum);
    const index = Math.round(frame.startSample / this.hopSize);
    // A missing frame leaves a gap: its place stays empty and nothing is compared across it.
    const adjacent = this.previousMagnitudes !== undefined && index === this.strength.length;
    while (this.strength.length < index) this.pushOnsetChange(noOnsetChange);
    if (!adjacent) this.previousMagnitudes = undefined;
    this.pushOnsetChange(this.previousMagnitudes
      ? onsetChange(result.spectrum.magnitudes, this.previousMagnitudes, this.earlierMagnitudes)
      : noOnsetChange);
    this.earlierMagnitudes = this.previousMagnitudes;
    this.previousMagnitudes = result.spectrum.magnitudes;
    this.frames.push({
      timeSeconds: (frame.startSample + this.frameSize / 2) / this.sampleRateHz,
      rms: result.level.rms,
      silent: result.level.silent,
      centroidHz: result.spectral.centroidHz,
      flatness: result.spectral.flatness,
      rolloffHz: result.spectral.rolloffHz,
      periodicity: result.spectral.periodicity,
      pitchHz: result.pitch.frequencyHz,
    });
    if (!adjacent) this.chordWindowFill = 0;
    this.addNewSamples(adjacent ? frame.samples.subarray(this.frameSize - this.hopSize) : frame.samples, frame.startSample + this.frameSize);
    return result;
  }

  summary(): AudioSelectionSummary {
    const sounding = this.frames.filter(({ silent }) => !silent);
    // Quieter frames may hold nothing but the room, whose noise would count as a very bright sound and whose hum as a pitch.
    const loudest = Math.max(0, ...sounding.map(({ rms }) => rms));
    const clear = sounding.filter(({ rms }) => rms >= loudest * quietestClearRatio);
    const centroids = clear.map(({ timeSeconds, centroidHz }) => ({ timeSeconds, value: centroidHz }));
    const lowest = centroids.reduce<number | null>((minimum, { value }) => minimum === null ? value : Math.min(minimum, value), null);
    const brightest = centroids.reduce<TimedValue | null>((best, point) => best === null || point.value > best.value ? point : best, null);
    const power = mean(sounding.map(({ rms }) => rms * rms));
    return Object.freeze({
      calibration: "uncalibrated",
      sampleRateHz: this.sampleRateHz,
      frameSize: this.frameSize,
      hopSize: this.hopSize,
      durationSeconds: this.endSample / this.sampleRateHz,
      frameCount: this.frames.length,
      soundingFrameCount: sounding.length,
      means: Object.freeze({
        levelDbfs: power === null ? null : 10 * Math.log10(power),
        spectralCentroidHz: mean(centroids.map(({ value }) => value)),
        spectralFlatness: mean(clear.map(({ flatness }) => flatness)),
        spectralRolloffHz: mean(clear.map(({ rolloffHz }) => rolloffHz)),
        periodicity: mean(clear.flatMap((frame) => frame.periodicity === null ? [] : [frame.periodicity])),
        pitchHz: lowerMedian(clear.flatMap(({ pitchHz }) => pitchHz === null ? [] : [pitchHz])),
      }),
      clippedSampleRatio: this.sampleCount === 0 ? 0 : this.clippedSamples / this.sampleCount,
      waveform: Object.freeze(reduceEnvelope(this.envelope, maximumEnvelopePoints)),
      estimatedNoiseFloorDbfs: noiseFloorDbfs(this.blockLevels),
      onsetSeries: Object.freeze({
        sampleRateHz: this.sampleRateHz,
        frameSize: this.frameSize,
        hopSize: this.hopSize,
        strength: Object.freeze([...this.strength]),
        ratio: Object.freeze([...this.ratio]),
        accent: Object.freeze([...this.accent]),
      }),
      centroidSeries: Object.freeze(averagedSeries(centroids, maximumSeriesPoints)),
      rmsSeries: Object.freeze(averagedSeries(this.frames.map(({ timeSeconds, rms }) => ({ timeSeconds, value: rms })), maximumSeriesPoints)),
      centroidRangeHz: lowest === null || brightest === null ? null : brightest.value - lowest,
      brightestAtSeconds: brightest?.timeSeconds ?? null,
      chordHypotheses: Object.freeze(this.chordFrameCount === 0 ? [] : rankChordHypotheses(this.chroma, this.noteChroma)),
    });
  }

  private pushOnsetChange(change: OnsetChange): void {
    this.strength.push(change.strength);
    this.ratio.push(change.ratio);
    this.accent.push(change.accent);
  }

  private addNewSamples(samples: Float32Array, endSample: number): void {
    this.envelope.push(envelopePoint(samples, endSample - samples.length));
    this.blockLevels.push(...blockLevelsDbfs(samples));
    this.sampleCount += samples.length;
    this.clippedSamples += Math.round(analyzeLevel(samples).clippedSampleRatio * samples.length);
    this.endSample = endSample;
    this.chordWindow.set(samples, this.chordWindowFill);
    this.chordWindowFill += samples.length;
    if (this.chordWindowFill < chordFrameSize) return;
    this.addChordFrame();
    this.chordWindow.copyWithin(0, chordFrameSize / 2);
    this.chordWindowFill = chordFrameSize / 2;
  }

  private addChordFrame(): void {
    const { rms, silent } = analyzeLevel(this.chordWindow);
    if (silent) return;
    const spectrum = this.analyzeSpectrum(this.chordWindow, this.sampleRateHz);
    const [chroma, notes] = [chromaFromSpectrum(spectrum), noteChromaFromSpectrum(spectrum)];
    // Weighted by level, so quiet room noise after a chord cannot outvote it.
    for (let pitchClass = 0; pitchClass < 12; pitchClass += 1) {
      this.chroma[pitchClass] += rms * chroma[pitchClass];
      this.noteChroma[pitchClass] += rms * notes[pitchClass];
    }
    this.chordFrameCount += 1;
  }
}

/** At most `maximumPoints` points, each the average of its neighbours in time. */
function averagedSeries(points: readonly TimedValue[], maximumPoints: number): TimedValue[] {
  const groupSize = Math.max(1, Math.ceil(points.length / maximumPoints));
  return Array.from({ length: Math.ceil(points.length / groupSize) }, (_, index) => {
    const group = points.slice(index * groupSize, (index + 1) * groupSize);
    return Object.freeze({
      timeSeconds: mean(group.map(({ timeSeconds }) => timeSeconds)) ?? 0,
      value: mean(group.map(({ value }) => value)) ?? 0,
    });
  });
}

function lowerMedian(values: readonly number[]): number | null {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted.length === 0 ? null : sorted[Math.floor((sorted.length - 1) / 2)];
}

function mean(values: readonly number[]): number | null {
  return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;
}
