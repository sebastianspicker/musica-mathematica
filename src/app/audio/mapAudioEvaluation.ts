import type { QueueStatus } from "../../audio/analysis/contracts";
import {
  analyzeOnsetSeries,
  type AudioSelectionSummary,
  type FrameAnalysis,
  type TemporalHypotheses,
} from "../../audio/analysis/analysis";
import { defaultOnsetThreshold, frameCentreSeconds } from "../../audio/analysis/flux";
import {
  audioAnalysisSettings,
  type AudioAnalysisSettings,
  type EvaluationOutput,
  type FactorValue,
  type LessonDefinition,
  type MeterBias,
  type ObservableRecord,
  type TracePoint,
} from "../../curriculum/contracts";

/** One capture or file range, kept as numbers only. A changed lesson setting is applied to it without the audio. */
export type AudioSegment = Readonly<{
  source: "microphone" | "file";
  /** Random; it says nothing about the audio or its file. */
  segmentId: string;
  summary: AudioSelectionSummary;
  droppedFrames: number;
}>;

export type CapturePreview = Readonly<{
  frame: FrameAnalysis;
  summary: AudioSelectionSummary;
  droppedFrames: number;
}>;

type LessonSettings = Readonly<{ lesson: LessonDefinition; factors: Readonly<Record<string, FactorValue>> }>;

/** What the panel holds at a moment: a running preview or a finished segment. */
export type LocalAudio = CapturePreview | AudioSegment;

export function localAudioToEvaluation(audio: LocalAudio, context: LessonSettings): EvaluationOutput {
  return "segmentId" in audio ? segmentToEvaluation(audio, context) : previewToEvaluation(audio, context);
}

export function droppedFrameCount(queue: QueueStatus): number {
  return queue.staleFrames + queue.sequenceGaps;
}

export function segmentToEvaluation(segment: AudioSegment, { lesson, factors }: LessonSettings): EvaluationOutput {
  const { summary } = segment;
  const settings = audioAnalysisSettings(lesson, factors);
  const temporal = temporalHypotheses(summary, settings);
  const source = segment.source === "microphone" ? "Microphone" : "Audio file mixed to one channel";
  return {
    headline: segment.source === "microphone" ? "Your recording" : "Your audio file",
    result: `${summary.durationSeconds.toFixed(1)} s analysed · ${temporal.onsetTimesSeconds.length} onsets`,
    observables: summaryObservables(summary, temporal),
    ...summaryTrace(summary, lesson),
    visualKind: "spectrum",
    annotation: "These values describe only the part you analysed. Pitch, chord, tempo and metre are guesses: check them by ear or against the score. The levels are uncalibrated.",
    provenance: {
      source: segment.source,
      calibration: "uncalibrated",
      method: methodText(source, settings),
      sampleRateHz: summary.sampleRateHz,
      frameSize: summary.frameSize,
      hopSize: summary.hopSize,
      droppedFrames: segment.droppedFrames,
      segmentId: segment.segmentId,
    },
  };
}

/** What the microphone hears right now. It has no segment id, because it is replaced four times a second. */
export function previewToEvaluation(preview: CapturePreview, { lesson, factors }: LessonSettings): EvaluationOutput {
  const { frame, summary } = preview;
  const settings = audioAnalysisSettings(lesson, factors);
  const stride = Math.max(1, Math.ceil(frame.spectrum.magnitudes.length / 128));
  return {
    headline: "Recording now",
    result: previewResult(frame),
    observables: summaryObservables(summary, temporalHypotheses(summary, settings)),
    trace: Array.from(frame.spectrum.magnitudes).flatMap((magnitude, index): TracePoint[] => (
      index % stride === 0 ? [{ x: frame.spectrum.frequenciesHz[index], y: magnitude, series: "Spectrum now" }] : []
    )),
    traceAxes: {
      x: { label: "Frequency", unit: "Hz" },
      y: { label: "Magnitude", unit: null },
    },
    visualKind: "spectrum",
    annotation: "A preview while the capture runs. The result that you can record follows when it ends.",
    provenance: {
      source: "microphone",
      calibration: "uncalibrated",
      method: methodText("Microphone preview", settings),
      sampleRateHz: summary.sampleRateHz,
      frameSize: summary.frameSize,
      hopSize: summary.hopSize,
      droppedFrames: preview.droppedFrames,
    },
  };
}

function previewResult(frame: FrameAnalysis): string {
  if (frame.level.silent) return "Below −60 dBFS";
  const level = `${frame.level.dbfs.toFixed(1)} dBFS`;
  return frame.pitch.frequencyHz === null ? `${level} · no clear pitch` : `${frame.pitch.frequencyHz.toFixed(1)} Hz · ${level}`;
}

// A bar of 6 counts as two groups of three, so it belongs to one family only.
const meterCandidates: Readonly<Record<MeterBias, readonly number[]>> = {
  mixed: [2, 3, 4, 6],
  duple: [2, 4],
  triple: [3, 6],
};

function temporalHypotheses(summary: AudioSelectionSummary, settings: AudioAnalysisSettings): TemporalHypotheses {
  return analyzeOnsetSeries(summary.onsetSeries, {
    onsetThreshold: settings.onsetSensitivity,
    meterCandidates: meterCandidates[settings.meterBias ?? "mixed"],
  });
}

const noTempo = "no clear tempo";
const noMeter = "no clear metre";
const noChord = "no chord found";

function summaryObservables(summary: AudioSelectionSummary, temporal: TemporalHypotheses): ObservableRecord[] {
  const { means } = summary;
  return [
    { ...hypothesis("onsetCount", "Onsets above threshold", temporal.onsetTimesSeconds.length), precision: 0 },
    ...ranked("tempo", "Tempo candidate", temporal.tempoHypotheses.map(({ bpm, confidence }) => `${bpm.toFixed(1)} BPM (${confidence.toFixed(2)})`), noTempo),
    ...ranked("meter", "Metre candidate", temporal.meterHypotheses.map(({ beatsPerBar, confidence }) => `${beatsPerBar} beats (${confidence.toFixed(2)})`), noMeter),
    measured("pitch", "Pitch candidate (one voice)", means.pitchHz, "Hz", 1, "hypothesis.transcription"),
    ...chordObservables(summary),
    measured("centroid", "Mean spectral centroid", means.spectralCentroidHz, "Hz", 0),
    measured("centroidRange", "Centroid range", summary.centroidRangeHz, "Hz", 0),
    measured("brightestAt", "Brightest moment", summary.brightestAtSeconds, "s", 2),
    measured("flatness", "Mean spectral flatness", means.spectralFlatness, null, 3),
    measured("rolloff", "Mean 85% roll-off", means.spectralRolloffHz, "Hz", 0),
    measured("periodicity", "Mean periodicity", means.periodicity, null, 2),
    measured("meanDbfs", "Mean level", means.levelDbfs, "dBFS", 1),
    Number.isFinite(summary.estimatedNoiseFloorDbfs)
      ? measured("noiseFloor", "Level of the quietest tenth", summary.estimatedNoiseFloorDbfs, "dBFS", 1)
      : observed("noiseFloor", "Level of the quietest tenth", "digital silence", null),
    observed("soundingFrames", "Frames above −60 dBFS", `${summary.soundingFrameCount} of ${summary.frameCount}`, null),
    measured("clipping", "Clipped samples", 100 * summary.clippedSampleRatio, "%", 2),
  ];
}

function chordObservables({ chordHypotheses }: AudioSelectionSummary): ObservableRecord[] {
  const labels = chordHypotheses.map(({ label, confidence }) => (
    // A lone "No chord" is a finding about the notes, not a template match.
    chordHypotheses.length === 1 ? label : `${label} (${confidence.toFixed(2)})`
  ));
  const [first, second] = chordHypotheses;
  return [
    ...ranked("chord", "Chord candidate", labels, noChord).map((record) => ({ ...record, label: `${record.label} (template match)` })),
    second
      ? { ...hypothesis("gap", "Gap between the two best chords", first.confidence - second.confidence), precision: 3 }
      : hypothesis("gap", "Gap between the two best chords", "no second chord"),
  ];
}

/** One record per candidate; the first always exists, so a lesson can rely on its id. */
function ranked(id: string, label: string, values: readonly string[], missing: string): ObservableRecord[] {
  return (values.length > 0 ? values : [missing]).slice(0, 3).map((value, index) => hypothesis(`${id}${index + 1}`, `${label} ${index + 1}`, value));
}

function measured(id: string, label: string, value: number | null, unit: string | null, precision: number, claimId = "measurement.local"): ObservableRecord {
  return value === null || !Number.isFinite(value)
    ? { ...observed(id, label, "none found", null), claimId }
    : { ...observed(id, label, value, unit), claimId, precision };
}

function observed(id: string, label: string, value: number | string, unit: string | null): ObservableRecord {
  return { id, label, value, unit, aggregation: "distribution", claimId: "measurement.local" };
}

function hypothesis(id: string, label: string, value: number | string): ObservableRecord {
  return { ...observed(id, label, value, null), claimId: "hypothesis.transcription" };
}

/** At most 256 points, the most a stored run keeps. */
function summaryTrace(summary: AudioSelectionSummary, lesson: LessonDefinition): Pick<EvaluationOutput, "trace" | "traceAxes"> {
  const time = { label: "Time", unit: "s" };
  if (lesson.keyObservableIds.some((id) => id === "centroidRange" || id === "brightestAt")) {
    const loudest = Math.max(...summary.rmsSeries.map(({ value }) => value), Number.MIN_VALUE);
    return {
      trace: [
        ...summary.centroidSeries.map(({ timeSeconds, value }) => ({ x: timeSeconds, y: value / 1000, series: "Spectral centroid (kHz)" })),
        ...summary.rmsSeries.map(({ timeSeconds, value }) => ({ x: timeSeconds, y: value / loudest, series: "Level (loudest = 1)" })),
      ],
      traceAxes: { x: time, y: { label: "Centroid in kHz, or relative level", unit: null } },
    };
  }
  return {
    trace: [
      ...summary.waveform.flatMap((point): TracePoint[] => {
        const x = point.startSample / summary.sampleRateHz;
        return [{ x, y: point.minimum, series: "Waveform minimum" }, { x, y: point.maximum, series: "Waveform maximum" }];
      }),
      ...onsetStrengthTrace(summary),
    ],
    traceAxes: { x: time, y: { label: "Amplitude, or onset strength (strongest = 1)", unit: null } },
  };
}

const maximumOnsetPoints = 128;

/** Keeps the maximum of each bucket, so no peak behind an onset disappears from the drawing. */
function onsetStrengthTrace({ onsetSeries }: AudioSelectionSummary): TracePoint[] {
  const { strength } = onsetSeries;
  const strongest = Math.max(...strength, Number.MIN_VALUE);
  const bucketSize = Math.max(1, Math.ceil(strength.length / maximumOnsetPoints));
  return Array.from({ length: Math.ceil(strength.length / bucketSize) }, (_, bucket) => {
    const values = strength.slice(bucket * bucketSize, (bucket + 1) * bucketSize);
    const peak = values.reduce((best, value, index) => value > values[best] ? index : best, 0);
    return {
      x: frameCentreSeconds(onsetSeries, bucket * bucketSize + peak),
      y: values[peak] / strongest,
      series: "Onset strength",
    };
  });
}

function methodText(source: string, settings: AudioAnalysisSettings): string {
  const threshold = (settings.onsetSensitivity ?? defaultOnsetThreshold).toFixed(2);
  return `${source}, analysed in this browser in half-overlapping Hann frames; chords use frames of 8,192 samples; onset threshold ${threshold}, metre family ${settings.meterBias ?? "mixed"}. The audio was not kept.`;
}
