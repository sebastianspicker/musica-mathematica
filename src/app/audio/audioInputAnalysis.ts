import { AUDIO_ANALYSIS_LIMITS, AudioInputError, type SafeMediaSettings } from "../../audio/analysis/contracts";
import type { AudioSelectionSummary } from "../../audio/analysis/analysis";
import { assertMicrophoneAvailable, startMicrophoneSession, type MicrophoneSession } from "../../audio/browser/capture";
import { decodeAudioSelection, probeAudioDuration, validateAudioFile } from "../../audio/browser/fileInput";
import {
  analyzeSelectionInWorker,
  prepareMicrophoneAnalysisPipeline,
  type AnalysisPipeline,
  type PreparedAnalysisPipeline,
} from "../../audio/browser/workerClient";
import {
  captureProcessorModuleUrl,
  createSelectionAnalysisWorker,
  createStreamingAnalysisWorker,
} from "../../audio/browser/runtime";
import type { AudioPhase } from "../../ui/audio/AudioInputControls";
import { droppedFrameCount, type LocalAudio } from "./mapAudioEvaluation";

type AnalysisStateSetters = Readonly<{
  setAudio: (audio: LocalAudio | null) => void;
  setPhase: (phase: AudioPhase) => void;
  setStatus: (status: string) => void;
}>;

export type AnalysisRequestGate = Readonly<{
  isCurrent: () => boolean;
  registerCleanup: (cleanup: () => void) => void;
  clearCleanup: (cleanup: () => void) => void;
}>;

type MicrophoneAnalysisRequest = Readonly<{
  durationSeconds: number;
  frameSize: 2048 | 4096;
  gate: AnalysisRequestGate;
  state: AnalysisStateSetters;
  setSettings: (settings: SafeMediaSettings | null) => void;
  /** Called once the capture runs, with the function that ends it early and keeps the result. */
  onCapturing: (finishEarly: () => void) => void;
  /** Called before the microphone opens, so other sound can stop. */
  onCaptureStart?: () => void;
}>;

export async function startMicrophoneAnalysis(request: MicrophoneAnalysisRequest): Promise<void> {
  const { durationSeconds, frameSize, gate, onCapturing, onCaptureStart, setSettings, state } = request;
  const { setAudio, setPhase, setStatus } = state;
  setSettings(null);
  begin(state, "preparing", "Getting ready…");
  const microphoneRequest = { userInitiated: true, durationSeconds };
  let context: AudioContext | null;
  try {
    assertMicrophoneAvailable(microphoneRequest);
    context = createAudioContext();
  } catch (error) {
    fail(state, microphoneErrorMessage(error));
    return;
  }
  if (!context) {
    fail(state, "This browser cannot analyse sound (Web Audio is missing).");
    return;
  }
  onCaptureStart?.();
  const resources = createMicrophoneResources(context);
  const { cleanup } = resources;
  gate.registerCleanup(cleanup);
  let analysisFailed = false;
  try {
    const preparation = prepareMicrophoneAnalysisPipeline(context, {
      frameSize,
      queueCapacity: AUDIO_ANALYSIS_LIMITS.defaultQueueCapacity,
      workletModuleUrl: captureProcessorModuleUrl,
      workerFactory: createStreamingAnalysisWorker,
      onPreview: (frame, summary, queue) => {
        if (!gate.isCurrent() || analysisFailed) return;
        setAudio({ frame, summary, droppedFrames: droppedFrameCount(queue) });
      },
      onError: () => {
        if (!gate.isCurrent()) return;
        analysisFailed = true;
        cleanup();
        gate.clearCleanup(cleanup);
        fail(state, analysisFailedMessage);
      },
    });
    resources.setPreparation(preparation);
    if (analysisFailed) return;
    setPhase("permission");
    setStatus("Allow the microphone when the browser asks.");
    const session = await startMicrophoneSession(microphoneRequest);
    resources.setSessionStop(session.stop);
    if (!gate.isCurrent() || analysisFailed) return;
    setSettings(session.settings);
    const pipeline = await connectBeforeDeadline(context, preparation, session);
    if (!pipeline) {
      cleanup();
      gate.clearCleanup(cleanup);
      if (gate.isCurrent()) fail(state, "The capture ended before the analysis was ready. Try again.");
      return;
    }
    resources.setPipeline(pipeline);
    if (!gate.isCurrent()) return;
    resources.watchInterruption(() => session.end("disconnected"));
    setPhase("capturing");
    setStatus("Recording. Play or sing now.");
    onCapturing(() => session.end("finished"));
    void finishAtSessionEnd({ cleanup, gate, pipeline, session, state });
  } catch (error) {
    cleanup();
    gate.clearCleanup(cleanup);
    if (!gate.isCurrent() || analysisFailed) return;
    fail(state, microphoneErrorMessage(error));
  }
}

const analysisFailedMessage = "The analysis stopped because of an error. Try again.";

export function microphoneErrorMessage(error: unknown): string {
  if (error instanceof AudioInputError) return error.message;
  switch (error instanceof Error ? error.name : "") {
    case "NotAllowedError": return "Microphone access was refused. Allow it in the browser's site settings, or use a file.";
    case "NotFoundError": return "No microphone was found.";
    case "NotReadableError": return "The microphone could not be opened. Another program may be using it.";
    default: return "The microphone could not be started.";
  }
}

type MicrophoneResources = Readonly<{
  cleanup: () => void;
  setPipeline: (pipeline: AnalysisPipeline) => void;
  setPreparation: (preparation: PreparedAnalysisPipeline) => void;
  setSessionStop: (stop: () => void) => void;
  /** Calls back when the system takes the audio away, for example for a phone call. */
  watchInterruption: (onInterrupted: () => void) => void;
}>;

function begin(state: AnalysisStateSetters, phase: AudioPhase, status: string): void {
  state.setPhase(phase);
  state.setStatus(status);
  state.setAudio(null);
}

function fail(state: AnalysisStateSetters, status: string): void {
  state.setAudio(null);
  state.setPhase("idle");
  state.setStatus(status);
}

const FILE_DECODE_SAMPLE_RATE_HZ = 44_100;

function createAudioContext(): AudioContext | null {
  const AudioContextCtor = window.AudioContext;
  return AudioContextCtor ? new AudioContextCtor() : null;
}

function createMicrophoneResources(context: AudioContext): MicrophoneResources {
  let stopSession: (() => void) | undefined;
  let preparation: PreparedAnalysisPipeline | undefined;
  let pipeline: AnalysisPipeline | undefined;
  let cleaned = false;
  const closeContext = createContextCloser(context);
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    context.onstatechange = null;
    pipeline?.stop();
    preparation?.stop();
    stopSession?.();
    pipeline = undefined;
    preparation = undefined;
    stopSession = undefined;
    closeContext();
  };
  return {
    setSessionStop: (nextStop) => {
      if (cleaned) nextStop();
      else stopSession = nextStop;
    },
    setPreparation: (nextPreparation) => {
      if (cleaned) nextPreparation.stop();
      else preparation = nextPreparation;
    },
    setPipeline: (nextPipeline) => {
      if (cleaned) nextPipeline.stop();
      else pipeline = nextPipeline;
    },
    watchInterruption: (onInterrupted) => {
      if (cleaned) return;
      context.onstatechange = () => {
        if (context.state !== "running") onInterrupted();
      };
    },
    cleanup,
  };
}

function createContextCloser(context: AudioContext): () => void {
  let contextClosed = false;
  return () => {
    if (contextClosed) return;
    contextClosed = true;
    void context.close().catch(() => undefined); // The browser may already have closed it.
  };
}

type ConnectionOutcome =
  | Readonly<{ kind: "connected"; pipeline: AnalysisPipeline }>
  | Readonly<{ kind: "ended" }>
  | Readonly<{ kind: "failed"; error: unknown }>;

async function connectBeforeDeadline(
  context: AudioContext,
  preparation: PreparedAnalysisPipeline,
  session: MicrophoneSession,
): Promise<AnalysisPipeline | null> {
  let sessionEnded = false;
  const ended = session.ended.then<ConnectionOutcome>(() => {
    sessionEnded = true;
    return { kind: "ended" };
  });
  const connection = (async (): Promise<ConnectionOutcome> => {
    if (context.state === "suspended") await context.resume();
    if (sessionEnded) return { kind: "ended" };
    return { kind: "connected", pipeline: await preparation.connect(session.stream) };
  })().catch<ConnectionOutcome>((error: unknown) => ({ kind: "failed", error }));
  const outcome = await Promise.race([connection, ended]);
  if (outcome.kind === "connected") return outcome.pipeline;
  if (outcome.kind === "failed") throw outcome.error;
  preparation.stop();
  return null;
}

async function finishAtSessionEnd(request: Readonly<{
  cleanup: () => void;
  gate: AnalysisRequestGate;
  pipeline: AnalysisPipeline;
  session: MicrophoneSession;
  state: AnalysisStateSetters;
}>): Promise<void> {
  const { cleanup, gate, pipeline, session, state } = request;
  const reason = await session.ended;
  if (reason === "stopped" || !gate.isCurrent()) return;
  state.setPhase("finishing");
  state.setStatus("Working out the result…");
  try {
    const { queue, summary } = await pipeline.finish();
    if (!gate.isCurrent()) return;
    if (!hasSound(summary)) {
      fail(state, "No usable sound was captured. Check the input level and try again.");
      return;
    }
    const droppedFrames = droppedFrameCount(queue);
    state.setAudio({ source: "microphone", segmentId: newSegmentId(), summary, droppedFrames });
    state.setPhase("idle");
    state.setStatus([
      reason === "disconnected" ? "The microphone stopped early." : "Done.",
      analysedText(summary),
      ...(droppedFrames > 0 ? [`${droppedFrames} short stretches are missing because the computer was busy.`] : []),
    ].join(" "));
  } catch {
    if (gate.isCurrent()) fail(state, analysisFailedMessage);
  } finally {
    cleanup();
    gate.clearCleanup(cleanup);
  }
}

function hasSound(summary: AudioSelectionSummary | null): summary is AudioSelectionSummary {
  return summary !== null && summary.soundingFrameCount > 0;
}

function analysedText(summary: AudioSelectionSummary): string {
  return `${summary.durationSeconds.toFixed(1)} s analysed. The audio was not kept.`;
}

/** Random, so two runs can show that they used the same audio without saying anything about it. */
function newSegmentId(): string {
  // Plain http pages have no randomUUID, but files can be analysed there.
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

type FileLengthRequest = Readonly<{ file: File; gate: AnalysisRequestGate; state: AnalysisStateSetters }>;

/** Reads the length of a chosen file; null when the file cannot be used or the request was cancelled. */
export async function readFileLength({ file, gate, state }: FileLengthRequest): Promise<number | null> {
  begin(state, "reading", "Reading the length of the file…");
  const controller = new AbortController();
  const cleanup = () => controller.abort();
  gate.registerCleanup(cleanup);
  try {
    validateAudioFile(file);
    const durationSeconds = await probeAudioDuration(file, controller.signal);
    if (!gate.isCurrent()) return null;
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
      fail(state, "The browser could not find the length of this file. Try another format, for example WAV.");
      return null;
    }
    if (durationSeconds > AUDIO_ANALYSIS_LIMITS.maximumDecodedSeconds) {
      fail(state, `The file is longer than ${AUDIO_ANALYSIS_LIMITS.maximumDecodedSeconds} s. Shorten it first.`);
      return null;
    }
    state.setPhase("idle");
    state.setStatus("Choose the part to analyse.");
    return durationSeconds;
  } catch (error) {
    if (gate.isCurrent()) fail(state, fileErrorMessage(error));
    return null;
  } finally {
    gate.clearCleanup(cleanup);
  }
}

type FileAnalysisRequest = Readonly<{
  file: File | null;
  frameSize: 2048 | 4096;
  gate: AnalysisRequestGate;
  selectionDuration: number;
  selectionStart: number;
  state: AnalysisStateSetters;
}>;

export async function analyzeFileSelection(request: FileAnalysisRequest): Promise<void> {
  const { file, frameSize, gate, selectionDuration, selectionStart, state } = request;
  if (!file) {
    state.setStatus("Choose an audio file first.");
    return;
  }
  const decoder = createFileDecoder();
  if (!decoder) {
    state.setStatus("This browser cannot analyse sound (Web Audio is missing).");
    return;
  }
  begin(state, "analysing", "Analysing the chosen part…");
  const controller = new AbortController();
  const cleanup = () => controller.abort();
  gate.registerCleanup(cleanup);
  try {
    const { provenance, samples } = await decodeAudioSelection(
      file,
      decoder,
      { startSeconds: selectionStart, endSeconds: selectionStart + selectionDuration },
      { signal: controller.signal },
    );
    if (!isCurrentFileAnalysis(gate, controller)) return;
    if (samples.length < frameSize) {
      throw new AudioInputError("invalid-selection", "This part is too short to analyse. Choose at least 0.1 s.");
    }
    const summary = await analyzeSelectionInWorker(samples, provenance.sampleRateHz, {
      frameSize,
      signal: controller.signal,
      workerFactory: createSelectionAnalysisWorker,
    });
    if (!isCurrentFileAnalysis(gate, controller)) return;
    if (!hasSound(summary)) {
      fail(state, "This part of the file is silent. Choose another part.");
      return;
    }
    state.setAudio({ source: "file", segmentId: newSegmentId(), summary, droppedFrames: 0 });
    state.setPhase("idle");
    state.setStatus(`Done. ${analysedText(summary)}`);
  } catch (error) {
    if (gate.isCurrent()) fail(state, fileErrorMessage(error));
  } finally {
    cleanup();
    gate.clearCleanup(cleanup);
  }
}

function fileErrorMessage(error: unknown): string {
  return error instanceof AudioInputError ? error.message : analysisFailedMessage;
}

// An offline context needs no audio device and decodes at a fixed rate, whatever the output device uses.
function createFileDecoder(): OfflineAudioContext | null {
  const OfflineAudioContextCtor = window.OfflineAudioContext;
  return OfflineAudioContextCtor ? new OfflineAudioContextCtor(1, 1, FILE_DECODE_SAMPLE_RATE_HZ) : null;
}

function isCurrentFileAnalysis(gate: AnalysisRequestGate, controller: AbortController): boolean {
  return gate.isCurrent() && !controller.signal.aborted;
}
