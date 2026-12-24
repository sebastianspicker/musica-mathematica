/// <reference lib="webworker" />

import {
  analyzeAudioSelection,
  SelectionCollector,
  type FrameAnalysis,
} from "../analysis/analysis";
import { AUDIO_ANALYSIS_LIMITS, assertSupportedFrameSize, type AudioFrame } from "../analysis/contracts";
import { analyzeSpectrumWithFftJs } from "../analysis/fftJsAdapter";
import { AudioFrameSequenceTracker } from "../protocol/frameQueue";
import type {
  AnalysisWorkerMessage,
  WorkerAttachMessage,
  WorkerFrameMessage,
  WorkerSelectionMessage,
  WorkerStreamEndMessage,
  WorkletCreditMessage,
} from "../protocol/messages";

const workerScope = self as DedicatedWorkerGlobalScope;

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isWorkerFrameMessage(message: unknown): message is WorkerFrameMessage {
  if (!isObjectRecord(message) || message.type !== "audio-frame" || !isObjectRecord(message.frame)) return false;
  const frame = message.frame;
  const numericFields = [frame.sequence, frame.startSample, frame.sampleRateHz, frame.droppedBefore];
  return numericFields.every((value) => typeof value === "number") && frame.samples instanceof Float32Array;
}

function isWorkerStreamEndMessage(message: unknown): message is WorkerStreamEndMessage {
  return isObjectRecord(message) && message.type === "audio-stream-end" && typeof message.droppedBefore === "number";
}

function postAnalysisError(error: unknown, requestId?: string): void {
  const message: AnalysisWorkerMessage = {
    type: "analysis-error",
    ...(requestId === undefined ? {} : { requestId }),
    message: error instanceof Error ? error.message : "Unknown audio-analysis error",
  };
  workerScope.postMessage(message);
}

function handleSelectionAnalysis(message: WorkerSelectionMessage): void {
  try {
    const response: AnalysisWorkerMessage = {
      type: "selection-result",
      requestId: message.requestId,
      result: analyzeAudioSelection(message.samples, message.sampleRateHz, analyzeSpectrumWithFftJs, message.frameSize),
    };
    workerScope.postMessage(response);
  } catch (error) {
    postAnalysisError(error, message.requestId);
  }
}

type StreamingAnalysisSession = {
  readonly inputPort: MessagePort;
  readonly queue: AudioFrameSequenceTracker;
  accepting: boolean;
  collector: SelectionCollector | null;
  lastPublishedStartSeconds: number | null;
};

const PREVIEW_INTERVAL_SECONDS = 0.25;

function handleStreamingFrame(session: StreamingAnalysisSession, { frame }: WorkerFrameMessage): void {
  try {
    if (!session.accepting) return;
    // The deadline ends a capture long before this; it only keeps the history finite.
    if (frame.startSample / frame.sampleRateHz > AUDIO_ANALYSIS_LIMITS.maximumSelectionSeconds) return;
    if (!session.queue.accept(frame).accepted) return;
    const result = collectorFor(session, frame).add(frame);
    if (shouldPublishPreview(session, result.startSeconds)) publishPreview(session, result);
  } catch (error) {
    postAnalysisError(error);
  } finally {
    const credit: WorkletCreditMessage = { type: "credits", count: 1 };
    session.inputPort.postMessage(credit);
  }
}

function collectorFor(session: StreamingAnalysisSession, frame: AudioFrame): SelectionCollector {
  if (session.collector) return session.collector;
  const frameSize = frame.samples.length;
  assertSupportedFrameSize(frameSize);
  session.collector = new SelectionCollector(frame.sampleRateHz, frameSize, analyzeSpectrumWithFftJs);
  return session.collector;
}

function shouldPublishPreview(session: StreamingAnalysisSession, startSeconds: number): boolean {
  return session.lastPublishedStartSeconds === null
    || startSeconds - session.lastPublishedStartSeconds >= PREVIEW_INTERVAL_SECONDS;
}

function publishPreview(session: StreamingAnalysisSession, frame: FrameAnalysis): void {
  if (!session.collector) return;
  const response: AnalysisWorkerMessage = {
    type: "analysis-result",
    frame,
    summary: session.collector.summary(),
    queue: session.queue.getStatus(),
  };
  session.lastPublishedStartSeconds = frame.startSeconds;
  workerScope.postMessage(response);
}

function completeStreamingAnalysis(session: StreamingAnalysisSession, droppedAtEnd: number): void {
  if (!session.accepting) return;
  session.accepting = false;
  session.queue.noteDroppedAtEnd(droppedAtEnd);
  const response: AnalysisWorkerMessage = {
    type: "analysis-complete",
    summary: session.collector?.summary() ?? null,
    queue: session.queue.getStatus(),
  };
  workerScope.postMessage(response);
}

function attachStreamingAnalysis(message: WorkerAttachMessage): void {
  const session: StreamingAnalysisSession = {
    inputPort: message.port,
    queue: new AudioFrameSequenceTracker(),
    accepting: true,
    collector: null,
    lastPublishedStartSeconds: null,
  };
  session.inputPort.onmessage = (frameEvent: MessageEvent<unknown>) => {
    if (isWorkerFrameMessage(frameEvent.data)) {
      handleStreamingFrame(session, frameEvent.data);
    } else if (isWorkerStreamEndMessage(frameEvent.data)) {
      completeStreamingAnalysis(session, frameEvent.data.droppedBefore);
    }
  };
  session.inputPort.start();
  const initialCredit: WorkletCreditMessage = { type: "credits", count: message.queueCapacity };
  session.inputPort.postMessage(initialCredit);
}

workerScope.onmessage = (event: MessageEvent<WorkerAttachMessage | WorkerSelectionMessage>) => {
  if (event.data.type === "analyze-selection") {
    handleSelectionAnalysis(event.data);
    return;
  }
  attachStreamingAnalysis(event.data);
};

export {};
