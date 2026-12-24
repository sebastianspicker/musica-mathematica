import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalysisWorkerMessage } from "../protocol/messages";
import type { AudioSelectionSummary } from "../analysis/analysis";
import { analyzeSelectionInWorker, prepareMicrophoneAnalysisPipeline } from "./workerClient";

class WorkerHarness {
  onmessage: ((event: MessageEvent<AnalysisWorkerMessage>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  readonly postMessage = vi.fn();
  readonly terminate = vi.fn();

  emit(message: AnalysisWorkerMessage): void {
    this.onmessage?.({ data: message } as MessageEvent<AnalysisWorkerMessage>);
  }

  fail(message: string): void {
    this.onerror?.({ message } as ErrorEvent);
  }
}

class PortHarness {
  readonly postMessage = vi.fn();
}

class NodeHarness {
  static instances: NodeHarness[] = [];
  readonly options: AudioWorkletNodeOptions | undefined;
  readonly port = new PortHarness();
  readonly connect = vi.fn((next: unknown) => next);
  readonly disconnect = vi.fn();
  onprocessorerror: (() => void) | null = null;

  constructor(...nodeArguments: unknown[]) {
    this.options = nodeArguments[2] as AudioWorkletNodeOptions | undefined;
    NodeHarness.instances.push(this);
  }
}

function contextWith(moduleReady: Promise<void> = Promise.resolve()): AudioContext {
  const source = new NodeHarness();
  const gain = new NodeHarness() as NodeHarness & { gain: { value: number } };
  gain.gain = { value: 1 };
  return {
    audioWorklet: { addModule: vi.fn(() => moduleReady) },
    createMediaStreamSource: vi.fn(() => source),
    createGain: vi.fn(() => gain),
    destination: {},
  } as unknown as AudioContext;
}

function streamWithStop(): { stream: MediaStream; stop: ReturnType<typeof vi.fn> } {
  const stop = vi.fn();
  return {
    stream: { getTracks: () => [{ stop }] } as unknown as MediaStream,
    stop,
  };
}

function options(worker: WorkerHarness, overrides: Record<string, unknown> = {}) {
  return {
    workletModuleUrl: "/capture.js",
    workerFactory: () => worker as unknown as Worker,
    onPreview: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  NodeHarness.instances = [];
  vi.stubGlobal("AudioWorkletNode", NodeHarness);
  vi.stubGlobal("MessageChannel", class {
    readonly port1 = new PortHarness();
    readonly port2 = new PortHarness();
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("microphone analysis pipeline lifecycle", () => {
  it("reports a worker failure before permission and stops a late stream without waiting for worklet setup", async () => {
    const context = contextWith(new Promise<void>(() => undefined));
    const worker = new WorkerHarness();
    const onError = vi.fn();
    const prepared = prepareMicrophoneAnalysisPipeline(context, options(worker, { onError }));
    worker.fail("module could not load");
    expect(onError).toHaveBeenCalledWith("module could not load");
    expect(worker.terminate).toHaveBeenCalledOnce();
    const { stream, stop } = streamWithStop();
    await expect(prepared.connect(stream)).rejects.toThrow("module could not load");
    expect(stop).toHaveBeenCalledOnce();
    expect(context.createMediaStreamSource).not.toHaveBeenCalled();
    prepared.stop();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("cancels delayed setup and stops a late stream without attaching it", async () => {
    let releaseModule: () => void = () => undefined;
    const moduleReady = new Promise<void>((resolve) => {
      releaseModule = resolve;
    });
    const context = contextWith(moduleReady);
    const worker = new WorkerHarness();
    const prepared = prepareMicrophoneAnalysisPipeline(context, options(worker));
    const { stream, stop } = streamWithStop();

    const connection = prepared.connect(stream);
    prepared.stop();
    releaseModule();

    await expect(connection).rejects.toMatchObject({ name: "AbortError" });
    expect(stop).toHaveBeenCalledOnce();
    expect(context.createMediaStreamSource).not.toHaveBeenCalled();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("posts stop after attachment, stops tracks immediately, and resolves the worker's final response", async () => {
    const context = contextWith();
    const worker = new WorkerHarness();
    const onPreview = vi.fn();
    const prepared = prepareMicrophoneAnalysisPipeline(context, options(worker, { onPreview }));
    const { stream, stop } = streamWithStop();
    const pipeline = await prepared.connect(stream);
    const captureNode = NodeHarness.instances.at(-1);
    expect(captureNode).toBeDefined();

    const completion = pipeline.finish();

    expect(captureNode?.port.postMessage.mock.calls.map(([message]) => (
      (message as { type: string }).type
    ))).toEqual(["attach-output", "stop-capture"]);
    expect(stop).toHaveBeenCalledOnce();

    worker.emit({
      type: "analysis-complete",
      summary: null,
      queue: { accepted: true, staleFrames: 0, sequenceGaps: 0 },
    });

    await expect(completion).resolves.toMatchObject({ summary: null });
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(onPreview).not.toHaveBeenCalled();
  });

  it("aborts and reports a final-response timeout after the one bounded wait", async () => {
    vi.useFakeTimers();
    const context = contextWith();
    const worker = new WorkerHarness();
    const onError = vi.fn();
    const prepared = prepareMicrophoneAnalysisPipeline(context, options(worker, {
      completionTimeoutMilliseconds: 20,
      onError,
    }));
    const { stream } = streamWithStop();
    const pipeline = await prepared.connect(stream);

    const completion = pipeline.finish();
    const rejection = expect(completion).rejects.toThrow("within 20 ms");
    await vi.advanceTimersByTimeAsync(20);

    await rejection;
    expect(onError).toHaveBeenCalledWith(expect.stringContaining("within 20 ms"));
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("tears down the stream immediately when the worker itself fails", async () => {
    const context = contextWith();
    const worker = new WorkerHarness();
    const onError = vi.fn();
    const prepared = prepareMicrophoneAnalysisPipeline(context, options(worker, { onError }));
    const { stream, stop } = streamWithStop();
    await prepared.connect(stream);

    worker.fail("worker crashed");

    expect(stop).toHaveBeenCalledOnce();
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith("worker crashed");
  });

  it("asks the browser to mix every input channel down to one", async () => {
    const prepared = prepareMicrophoneAnalysisPipeline(contextWith(), options(new WorkerHarness()));
    await prepared.connect(streamWithStop().stream);
    expect(NodeHarness.instances.at(-1)?.options).toMatchObject({ channelCount: 1, channelCountMode: "explicit" });
  });

  it.each([
    ["an unreadable worker message", (worker: WorkerHarness) => worker.onmessageerror?.()],
    ["a failed capture processor", () => NodeHarness.instances.at(-1)?.onprocessorerror?.()],
    ["an analysis error", (worker: WorkerHarness) => worker.emit({ type: "analysis-error", message: "bad frame" })],
  ])("tears everything down after %s", async (_, failWith) => {
    const worker = new WorkerHarness();
    const onError = vi.fn();
    const prepared = prepareMicrophoneAnalysisPipeline(contextWith(), options(worker, { onError }));
    const { stream, stop } = streamWithStop();
    await prepared.connect(stream);

    failWith(worker);

    expect(stop).toHaveBeenCalledOnce();
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledOnce();
  });
});

describe("file selection in a worker", () => {
  function start(overrides: Partial<Parameters<typeof analyzeSelectionInWorker>[2]> = {}) {
    const worker = new WorkerHarness();
    const samples = new Float32Array(4_096);
    const result = analyzeSelectionInWorker(samples, 44_100, { workerFactory: () => worker as unknown as Worker, ...overrides });
    return { result, samples, worker };
  }

  it("transfers the samples and resolves with the summary for its own request", async () => {
    const { result, samples, worker } = start();
    const [message, transferred] = worker.postMessage.mock.calls[0] as [{ requestId: string }, unknown[]];
    expect(transferred).toEqual([samples.buffer]);
    const summary = { frameCount: 3 } as AudioSelectionSummary;
    worker.emit({ type: "selection-result", requestId: "another", result: {} as AudioSelectionSummary });
    expect(worker.terminate).not.toHaveBeenCalled();
    worker.emit({ type: "selection-result", requestId: message.requestId, result: summary });
    await expect(result).resolves.toBe(summary);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it.each([
    ["a worker failure", (worker: WorkerHarness) => worker.fail("out of memory"), "out of memory"],
    ["an unreadable message", (worker: WorkerHarness) => worker.onmessageerror?.(), "could not be read"],
    ["an analysis error", (worker: WorkerHarness) => worker.emit({ type: "analysis-error", requestId: "bounded-selection", message: "bad range" }), "bad range"],
  ])("rejects and ends the worker after %s", async (_, failWith, message) => {
    const { result, worker } = start();
    failWith(worker);
    await expect(result).rejects.toThrow(message);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("ends the worker when the learner cancels, before or during the analysis", async () => {
    const controller = new AbortController();
    const running = start({ signal: controller.signal });
    controller.abort();
    await expect(running.result).rejects.toMatchObject({ name: "AbortError" });
    expect(running.worker.terminate).toHaveBeenCalledOnce();

    const late = start({ signal: controller.signal });
    await expect(late.result).rejects.toMatchObject({ name: "AbortError" });
    expect(late.worker.postMessage).not.toHaveBeenCalled();
    expect(late.worker.terminate).toHaveBeenCalledOnce();
  });

  it("ends the worker when the samples cannot be sent", async () => {
    const worker = new WorkerHarness();
    worker.postMessage.mockImplementation(() => { throw new Error("cannot be cloned"); });
    await expect(analyzeSelectionInWorker(new Float32Array(4_096), 44_100, { workerFactory: () => worker as unknown as Worker })).rejects.toThrow("cannot be cloned");
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("gives up after a minute and leaves no timer behind", async () => {
    vi.useFakeTimers();
    const { result, worker } = start();
    const rejection = expect(result).rejects.toThrow("took too long");
    await vi.advanceTimersByTimeAsync(60_000);
    await rejection;
    expect(worker.terminate).toHaveBeenCalledOnce();

    const finished = start();
    finished.worker.emit({ type: "selection-result", requestId: "bounded-selection", result: {} as AudioSelectionSummary });
    await finished.result;
    expect(vi.getTimerCount()).toBe(0);
  });
});
