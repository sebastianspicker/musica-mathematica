import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalysisRequestGate } from "./audioInputAnalysis";

const workerClient = vi.hoisted(() => ({
  analyzeSelectionInWorker: vi.fn(),
  prepareMicrophoneAnalysisPipeline: vi.fn(),
}));

const fileInput = vi.hoisted(() => ({
  decodeAudioSelection: vi.fn(),
  probeAudioDuration: vi.fn(),
}));

vi.mock("../../audio/browser/workerClient", () => workerClient);
vi.mock("../../audio/browser/fileInput", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../audio/browser/fileInput")>(),
  ...fileInput,
}));
vi.mock("../../audio/browser/runtime", () => ({
  captureProcessorModuleUrl: "/capture.js",
  createSelectionAnalysisWorker: vi.fn(),
  createStreamingAnalysisWorker: vi.fn(),
}));

import { AudioInputError } from "../../audio/analysis/contracts";
import type { AudioSelectionSummary } from "../../audio/analysis/analysis";
import { analyzeFileSelection, microphoneErrorMessage, readFileLength, startMicrophoneAnalysis } from "./audioInputAnalysis";

const summary = { durationSeconds: 5, frameCount: 200, soundingFrameCount: 150 } as AudioSelectionSummary;
const queue = { accepted: true, staleFrames: 0, sequenceGaps: 0 };

class AudioContextHarness {
  static instances: AudioContextHarness[] = [];
  state = "running";
  onstatechange: (() => void) | null = null;
  readonly close = vi.fn(() => Promise.resolve());
  readonly resume = vi.fn(() => Promise.resolve());

  constructor() {
    AudioContextHarness.instances.push(this);
  }
}

function gateHarness(): { gate: AnalysisRequestGate; cancel(): void } {
  let current = true;
  let cleanup: (() => void) | null = null;
  return {
    gate: {
      isCurrent: () => current,
      registerCleanup: (nextCleanup) => {
        cleanup = nextCleanup;
      },
      clearCleanup: (finishedCleanup) => {
        if (cleanup === finishedCleanup) cleanup = null;
      },
    },
    cancel() {
      current = false;
      cleanup?.();
      cleanup = null;
    },
  };
}

function microphoneStream() {
  const stop = vi.fn();
  const track = {
    stop,
    getSettings: () => ({ sampleRate: 48_000 }),
  } as unknown as MediaStreamTrack;
  const stream = {
    getAudioTracks: () => [track],
    getTracks: () => [track],
  } as unknown as MediaStream;
  return { stream, stop, track };
}

function stateHarness() {
  return {
    setAudio: vi.fn(),
    setPhase: vi.fn(),
    setStatus: vi.fn(),
  };
}

function startRequest(gate: AnalysisRequestGate, state = stateHarness()) {
  return {
    request: {
      durationSeconds: 5,
      frameSize: 2_048 as const,
      gate,
      state,
      setSettings: vi.fn(),
      onCapturing: vi.fn<(finishEarly: () => void) => void>(),
      onCaptureStart: vi.fn(),
    },
    state,
  };
}

beforeEach(() => {
  AudioContextHarness.instances = [];
  vi.clearAllMocks();
  vi.stubGlobal("window", { AudioContext: AudioContextHarness });
  vi.stubGlobal("isSecureContext", true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("microphone analysis orchestration", () => {
  it("cleans up at the acquisition deadline even when context resume has not resolved", async () => {
    vi.useFakeTimers();
    let resumeContext: () => void = () => undefined;
    const resume = vi.fn(() => new Promise<void>((resolve) => { resumeContext = resolve; }));
    const close = vi.fn(() => Promise.resolve());
    vi.stubGlobal("window", { AudioContext: class {
      readonly state = "suspended";
      readonly resume = resume;
      readonly close = close;
    } });
    const { stream, stop } = microphoneStream();
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => Promise.resolve(stream) } });
    const preparation = { connect: vi.fn(), stop: vi.fn() };
    workerClient.prepareMicrophoneAnalysisPipeline.mockReturnValue(preparation);
    const { request, state } = startRequest(gateHarness().gate);
    const started = startMicrophoneAnalysis(request);
    await vi.advanceTimersByTimeAsync(0);
    expect(resume).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(5_000);
    await started;
    expect(stop).toHaveBeenCalledOnce();
    expect(preparation.stop).toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
    expect(state.setPhase).toHaveBeenLastCalledWith("idle");
    expect(preparation.connect).not.toHaveBeenCalled();
    resumeContext();
    await Promise.resolve();
    expect(preparation.connect).not.toHaveBeenCalled();
  });

  it("aborts resources on a preparation error and never connects subsequently granted tracks", async () => {
    let grantPermission: (stream: MediaStream) => void = () => undefined;
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => new Promise<MediaStream>((resolve) => { grantPermission = resolve; }) } });
    const preparation = { connect: vi.fn(), stop: vi.fn() };
    workerClient.prepareMicrophoneAnalysisPipeline.mockReturnValue(preparation);
    const { request, state } = startRequest(gateHarness().gate);
    const started = startMicrophoneAnalysis(request);
    const options = workerClient.prepareMicrophoneAnalysisPipeline.mock.calls[0][1];
    options.onError("worker failed before permission");
    expect(preparation.stop).toHaveBeenCalledOnce();
    expect(state.setPhase).toHaveBeenLastCalledWith("idle");
    const { stream, stop } = microphoneStream();
    grantPermission(stream);
    await started;
    expect(stop).toHaveBeenCalledOnce();
    expect(preparation.connect).not.toHaveBeenCalled();
    expect(request.setSettings.mock.calls).toEqual([[null]]);
    expect(AudioContextHarness.instances[0].close).toHaveBeenCalledOnce();
  });

  it("prepares local resources before permission and stops a late granted stream after cancellation", async () => {
    let grantPermission: (stream: MediaStream) => void = () => undefined;
    const permission = new Promise<MediaStream>((resolve) => {
      grantPermission = resolve;
    });
    const getUserMedia = vi.fn(() => permission);
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    const preparation = { connect: vi.fn(), stop: vi.fn() };
    workerClient.prepareMicrophoneAnalysisPipeline.mockReturnValue(preparation);
    const requestGate = gateHarness();
    const { request } = startRequest(requestGate.gate);

    const started = startMicrophoneAnalysis(request);
    await Promise.resolve();
    expect(workerClient.prepareMicrophoneAnalysisPipeline.mock.invocationCallOrder[0]).toBeLessThan(
      getUserMedia.mock.invocationCallOrder[0],
    );

    requestGate.cancel();
    const { stream, stop } = microphoneStream();
    grantPermission(stream);
    await started;

    expect(stop).toHaveBeenCalledOnce();
    expect(preparation.stop).toHaveBeenCalledOnce();
    expect(preparation.connect).not.toHaveBeenCalled();
    expect(AudioContextHarness.instances[0].close).toHaveBeenCalledOnce();
  });

  it("uses the acquisition deadline to stop tracks, request ordered completion, and then leave busy state", async () => {
    vi.useFakeTimers();
    const { stream, stop } = microphoneStream();
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(() => Promise.resolve(stream)) } });
    const pipeline = {
      finish: vi.fn(() => Promise.resolve({
        summary,
        queue,
      })),
      stop: vi.fn(),
    };
    const preparation = { connect: vi.fn(() => Promise.resolve(pipeline)), stop: vi.fn() };
    workerClient.prepareMicrophoneAnalysisPipeline.mockReturnValue(preparation);
    const requestGate = gateHarness();
    const { request, state } = startRequest(requestGate.gate);

    await startMicrophoneAnalysis(request);
    expect(stop).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(5_000);

    expect(stop).toHaveBeenCalledOnce();
    expect(pipeline.finish).toHaveBeenCalledOnce();
    expect(state.setPhase).toHaveBeenLastCalledWith("idle");
    expect(state.setStatus).toHaveBeenLastCalledWith("Done. 5.0 s analysed. The audio was not kept.");
  });

  it("ends the segment and says so when the microphone disconnects", async () => {
    const { stream, track } = microphoneStream();
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(() => Promise.resolve(stream)) } });
    const pipeline = {
      finish: vi.fn(() => Promise.resolve({
        summary,
        queue,
      })),
      stop: vi.fn(),
    };
    workerClient.prepareMicrophoneAnalysisPipeline.mockReturnValue({ connect: vi.fn(() => Promise.resolve(pipeline)), stop: vi.fn() });
    const { request, state } = startRequest(gateHarness().gate);

    await startMicrophoneAnalysis(request);
    track.onended?.call(track, new Event("ended"));
    await vi.waitFor(() => expect(state.setPhase).toHaveBeenLastCalledWith("idle"));

    expect(pipeline.finish).toHaveBeenCalledOnce();
    expect(state.setStatus).toHaveBeenLastCalledWith(expect.stringContaining("stopped early"));
  });

  it("tears down prepared resources and acquired tracks when pipeline connection fails", async () => {
    const { stream, stop } = microphoneStream();
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(() => Promise.resolve(stream)) } });
    const preparation = {
      connect: vi.fn(() => Promise.reject(new Error("setup failed"))),
      stop: vi.fn(),
    };
    workerClient.prepareMicrophoneAnalysisPipeline.mockReturnValue(preparation);
    const requestGate = gateHarness();
    const { request, state } = startRequest(requestGate.gate);

    await startMicrophoneAnalysis(request);

    expect(stop).toHaveBeenCalledOnce();
    expect(preparation.stop).toHaveBeenCalledOnce();
    expect(AudioContextHarness.instances[0].close).toHaveBeenCalledOnce();
    expect(state.setPhase).toHaveBeenLastCalledWith("idle");
    expect(state.setStatus).toHaveBeenLastCalledWith("The microphone could not be started.");
  });

  function capturing(finish = vi.fn(() => Promise.resolve({ summary: summary as AudioSelectionSummary | null, queue }))) {
    const microphone = microphoneStream();
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(() => Promise.resolve(microphone.stream)) } });
    const pipeline = { finish, stop: vi.fn() };
    workerClient.prepareMicrophoneAnalysisPipeline.mockReturnValue({ connect: vi.fn(() => Promise.resolve(pipeline)), stop: vi.fn() });
    const requestGate = gateHarness();
    return { ...microphone, ...startRequest(requestGate.gate), pipeline, requestGate };
  }

  it("goes through its phases, tells the lesson before the microphone opens, and forgets old device settings", async () => {
    const { request, state, track } = capturing();
    await startMicrophoneAnalysis(request);
    track.onended?.call(track, new Event("ended"));
    await vi.waitFor(() => expect(state.setPhase).toHaveBeenLastCalledWith("idle"));

    expect(state.setPhase.mock.calls.flat()).toEqual(["preparing", "permission", "capturing", "finishing", "idle"]);
    expect(request.onCaptureStart).toHaveBeenCalledOnce();
    expect(request.onCaptureStart.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(navigator.mediaDevices.getUserMedia).mock.invocationCallOrder[0],
    );
    expect(request.setSettings.mock.calls).toEqual([[null], [{ sampleRate: 48_000 }]]);
  });

  it("keeps the result of a capture that the learner ends early", async () => {
    const { pipeline, request, state, stop } = capturing();
    await startMicrophoneAnalysis(request);
    request.onCapturing.mock.calls[0][0]();
    await vi.waitFor(() => expect(state.setPhase).toHaveBeenLastCalledWith("idle"));

    expect(stop).toHaveBeenCalledOnce();
    expect(pipeline.finish).toHaveBeenCalledOnce();
    expect(state.setAudio).toHaveBeenLastCalledWith({ source: "microphone", segmentId: expect.any(String), summary, droppedFrames: 0 });
  });

  it("throws a cancelled capture away and stops the tracks", async () => {
    const { pipeline, request, requestGate, state, stop } = capturing();
    await startMicrophoneAnalysis(request);
    requestGate.cancel();
    await Promise.resolve();

    expect(stop).toHaveBeenCalled();
    expect(pipeline.stop).toHaveBeenCalledOnce();
    expect(pipeline.finish).not.toHaveBeenCalled();
    expect(AudioContextHarness.instances[0].close).toHaveBeenCalledOnce();
    expect(state.setAudio.mock.calls).toEqual([[null]]);
  });

  it("discards the preview when the worker fails", async () => {
    const { request, state } = capturing();
    await startMicrophoneAnalysis(request);
    const options = workerClient.prepareMicrophoneAnalysisPipeline.mock.calls[0][1];
    options.onPreview({}, summary, queue);
    expect(state.setAudio).toHaveBeenLastCalledWith({ frame: {}, summary, droppedFrames: 0 });
    options.onError("out of memory");
    expect(state.setAudio).toHaveBeenLastCalledWith(null);
    expect(state.setStatus).toHaveBeenLastCalledWith("The analysis stopped because of an error. Try again.");
    options.onPreview({}, summary, queue);
    expect(state.setAudio).toHaveBeenLastCalledWith(null);
  });

  it("discards the preview when the analysis cannot finish", async () => {
    const { request, state } = capturing(vi.fn(() => Promise.reject(new Error("timeout"))));
    await startMicrophoneAnalysis(request);
    request.onCapturing.mock.calls[0][0]();
    await vi.waitFor(() => expect(state.setPhase).toHaveBeenLastCalledWith("idle"));
    expect(state.setAudio).toHaveBeenLastCalledWith(null);
  });

  it.each([["no frame", null], ["only silence", { ...summary, soundingFrameCount: 0 }]])("says so when the capture held %s", async (_, captured) => {
    const { request, state } = capturing(vi.fn(() => Promise.resolve({ summary: captured, queue })));
    await startMicrophoneAnalysis(request);
    request.onCapturing.mock.calls[0][0]();
    await vi.waitFor(() => expect(state.setPhase).toHaveBeenLastCalledWith("idle"));
    expect(state.setAudio).toHaveBeenLastCalledWith(null);
    expect(state.setStatus).toHaveBeenLastCalledWith("No usable sound was captured. Check the input level and try again.");
  });

  it("ends the capture when the system interrupts the audio", async () => {
    const { pipeline, request, state } = capturing();
    await startMicrophoneAnalysis(request);
    const context = AudioContextHarness.instances[0];
    context.state = "interrupted";
    context.onstatechange?.();
    await vi.waitFor(() => expect(state.setPhase).toHaveBeenLastCalledWith("idle"));
    expect(pipeline.finish).toHaveBeenCalledOnce();
    expect(state.setStatus).toHaveBeenLastCalledWith(expect.stringContaining("stopped early"));
    expect(context.onstatechange).toBeNull();
  });

  it("explains an insecure page before it sets anything up", async () => {
    vi.stubGlobal("isSecureContext", false);
    vi.stubGlobal("navigator", {});
    const { request, state } = startRequest(gateHarness().gate);
    await startMicrophoneAnalysis(request);
    expect(state.setStatus).toHaveBeenLastCalledWith("The microphone works only on a secure page (https). Use a file instead.");
    expect(state.setPhase).toHaveBeenLastCalledWith("idle");
    expect(AudioContextHarness.instances).toHaveLength(0);
    expect(request.onCaptureStart).not.toHaveBeenCalled();
  });

  it.each([
    ["NotAllowedError", "Microphone access was refused. Allow it in the browser's site settings, or use a file."],
    ["NotFoundError", "No microphone was found."],
    ["NotReadableError", "The microphone could not be opened. Another program may be using it."],
    ["TypeError", "The microphone could not be started."],
  ])("explains %s", async (name, message) => {
    const error = Object.assign(new Error("raw browser text"), { name });
    expect(microphoneErrorMessage(error)).toBe(message);
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => Promise.reject(error) } });
    workerClient.prepareMicrophoneAnalysisPipeline.mockReturnValue({ connect: vi.fn(), stop: vi.fn() });
    const { request, state } = startRequest(gateHarness().gate);
    await startMicrophoneAnalysis(request);
    expect(state.setStatus).toHaveBeenLastCalledWith(message);
    expect(AudioContextHarness.instances[0].close).toHaveBeenCalledOnce();
  });
});

describe("file analysis orchestration", () => {
  const offlineContexts: unknown[][] = [];
  beforeEach(() => {
    offlineContexts.length = 0;
    vi.stubGlobal("window", {
      AudioContext: AudioContextHarness,
      OfflineAudioContext: class {
        constructor(...args: unknown[]) { offlineContexts.push(args); }
      },
    });
  });

  const file = { type: "audio/wav", size: 1_024 } as File;
  const decoded = { samples: new Float32Array(4_096), provenance: { source: "file", sampleRateHz: 44_100 } };

  function fileRequest(chosen: File | null = file) {
    const state = stateHarness();
    return { request: { file: chosen, frameSize: 2_048 as const, gate: gateHarness().gate, selectionDuration: 4, selectionStart: 0, state }, state };
  }

  it("gives each analysed part its own id and decodes independently of the output device", async () => {
    fileInput.decodeAudioSelection.mockResolvedValue(decoded);
    workerClient.analyzeSelectionInWorker.mockResolvedValue(summary);
    const ids = [];
    for (let run = 0; run < 2; run += 1) {
      const { request, state } = fileRequest();
      await analyzeFileSelection(request);
      expect(state.setPhase.mock.calls.flat()).toEqual(["analysing", "idle"]);
      expect(state.setStatus).toHaveBeenLastCalledWith("Done. 5.0 s analysed. The audio was not kept.");
      ids.push(state.setAudio.mock.lastCall?.[0].segmentId);
    }
    expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(ids[1]).not.toBe(ids[0]);
    expect(AudioContextHarness.instances).toHaveLength(0);
    expect(offlineContexts).toEqual([[1, 1, 44_100], [1, 1, 44_100]]);
  });

  it("shows readable reasons and keeps no result when the analysis fails", async () => {
    for (const [error, message] of [
      [new AudioInputError("analysis-timeout", "The analysis took too long. Choose a shorter part."), "The analysis took too long. Choose a shorter part."],
      [new Error("raw worker text"), "The analysis stopped because of an error. Try again."],
    ] as const) {
      fileInput.decodeAudioSelection.mockResolvedValue(decoded);
      workerClient.analyzeSelectionInWorker.mockRejectedValue(error);
      const { request, state } = fileRequest();
      await analyzeFileSelection(request);
      expect(state.setAudio).toHaveBeenLastCalledWith(null);
      expect(state.setPhase).toHaveBeenLastCalledWith("idle");
      expect(state.setStatus).toHaveBeenLastCalledWith(message);
    }
  });

  it("asks for a file, and for another part when the chosen one is silent or too short", async () => {
    const none = fileRequest(null);
    await analyzeFileSelection(none.request);
    expect(none.state.setStatus.mock.calls).toEqual([["Choose an audio file first."]]);

    fileInput.decodeAudioSelection.mockResolvedValue(decoded);
    workerClient.analyzeSelectionInWorker.mockResolvedValue({ ...summary, soundingFrameCount: 0 });
    const silent = fileRequest();
    await analyzeFileSelection(silent.request);
    expect(silent.state.setStatus).toHaveBeenLastCalledWith("This part of the file is silent. Choose another part.");
    expect(silent.state.setAudio).toHaveBeenLastCalledWith(null);

    fileInput.decodeAudioSelection.mockResolvedValue({ ...decoded, samples: new Float32Array(100) });
    const short = fileRequest();
    await analyzeFileSelection(short.request);
    expect(short.state.setStatus).toHaveBeenLastCalledWith(expect.stringContaining("too short"));
  });

  it("reads the length of a chosen file, and explains a file that cannot be used", async () => {
    const read = async (chosen: File) => {
      const state = stateHarness();
      const seconds = await readFileLength({ file: chosen, gate: gateHarness().gate, state });
      expect(state.setPhase.mock.calls.flat()).toEqual(["reading", "idle"]);
      return { seconds, status: state.setStatus.mock.lastCall?.[0] };
    };
    fileInput.probeAudioDuration.mockResolvedValue(3);
    expect(await read(file)).toEqual({ seconds: 3, status: "Choose the part to analyse." });
    expect(await read({ type: "text/plain", size: 10 } as File)).toEqual({ seconds: null, status: expect.stringContaining("Choose an audio file") });
    fileInput.probeAudioDuration.mockResolvedValue(91);
    expect(await read(file)).toEqual({ seconds: null, status: expect.stringContaining("longer than 90 s") });
    fileInput.probeAudioDuration.mockResolvedValue(Infinity);
    expect(await read(file)).toEqual({ seconds: null, status: expect.stringContaining("length of this file") });
  });
});
