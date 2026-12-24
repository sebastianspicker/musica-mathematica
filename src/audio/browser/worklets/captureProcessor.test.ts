import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

class PortHarness {
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  readonly postMessage = vi.fn();
  readonly start = vi.fn();

  emit(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent<unknown>);
  }
}

type ProcessorHarness = Readonly<{
  port: PortHarness;
  process(inputs: Float32Array[][]): boolean;
}>;

let Processor: new (options: AudioWorkletNodeOptions) => ProcessorHarness;

async function loadProcessor(deviceRate: number): Promise<void> {
  vi.resetModules();
  class BaseProcessor {
    readonly port = new PortHarness();
  }
  vi.stubGlobal("AudioWorkletProcessor", BaseProcessor);
  vi.stubGlobal("sampleRate", deviceRate);
  vi.stubGlobal("registerProcessor", vi.fn((_: string, constructor: typeof Processor) => {
    Processor = constructor;
  }));
  await import("./captureProcessor");
}

function connectedProcessor(credits: number): { output: PortHarness; processor: ProcessorHarness } {
  const processor = new Processor({ processorOptions: { frameSize: 2_048 } } as AudioWorkletNodeOptions);
  const output = new PortHarness();
  processor.port.emit({ type: "attach-output", port: output as unknown as MessagePort });
  output.emit({ type: "credits", count: credits });
  return { output, processor };
}

const posted = (output: PortHarness): unknown[] => output.postMessage.mock.calls.map(([message]) => message as unknown);

beforeEach(() => loadProcessor(48_000));

afterEach(() => vi.unstubAllGlobals());

describe("capture worklet completion ordering", () => {
  it("stops accepting immediately and posts EOS after already-posted frames on the same port", () => {
    const processor = new Processor({ processorOptions: { frameSize: 2_048 } } as AudioWorkletNodeOptions);
    const output = new PortHarness();
    processor.port.emit({ type: "attach-output", port: output as unknown as MessagePort });
    output.emit({ type: "credits", count: 1 });

    processor.process([[Float32Array.from({ length: 2_048 }, () => 0.25)]]);
    processor.port.emit({ type: "stop-capture" });
    processor.process([[new Float32Array(2_048)]]);

    expect(output.postMessage.mock.calls.map(([message]) => (message as { type: string }).type)).toEqual([
      "audio-frame",
      "audio-stream-end",
    ]);
    expect(output.postMessage.mock.calls[0][0]).toMatchObject({
      type: "audio-frame",
      frame: { sequence: 0, startSample: 0 },
    });
  });

  it("counts frames dropped without a credit, before the next frame and at the end", () => {
    const { output, processor } = connectedProcessor(1);
    // One frame, then two without a credit.
    processor.process([[new Float32Array(2_048 + 2 * 1_024)]]);
    output.emit({ type: "credits", count: 1 });
    // One more frame, then three without a credit, then the end.
    processor.process([[new Float32Array(4 * 1_024)]]);
    processor.port.emit({ type: "stop-capture" });

    expect(posted(output)).toMatchObject([
      { type: "audio-frame", frame: { sequence: 0, droppedBefore: 0 } },
      { type: "audio-frame", frame: { sequence: 3, droppedBefore: 2 } },
      { type: "audio-stream-end", droppedBefore: 3 },
    ]);
  });

  it.each([[96_000, 48_000, 2], [88_200, 44_100, 2], [192_000, 48_000, 4], [44_100, 44_100, 1], [16_000, 16_000, 1]])(
    "delivers a %i Hz device at %i Hz",
    async (deviceRate, deliveredRate, reduction) => {
      await loadProcessor(deviceRate);
      const { output, processor } = connectedProcessor(1);
      processor.process([[Float32Array.from({ length: 2_048 * reduction }, (_, index) => Math.floor(index / reduction))]]);
      const [message] = posted(output) as [{ frame: { sampleRateHz: number; samples: Float32Array } }];
      expect(message.frame.sampleRateHz).toBe(deliveredRate);
      expect(Array.from(message.frame.samples.slice(0, 4))).toEqual([0, 1, 2, 3]);
    },
  );
});
