import type {
  WorkletAttachMessage,
  WorkletCreditMessage,
  WorkletStopMessage,
  WorkerFrameMessage,
  WorkerStreamEndMessage,
} from "../../protocol/messages";

declare const sampleRate: number;
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: AudioWorkletNodeOptions);
  abstract process(inputs: Float32Array[][], outputs: Float32Array[][], parameters: Record<string, Float32Array>): boolean;
}
declare function registerProcessor(name: string, processorCtor: new (options: AudioWorkletNodeOptions) => AudioWorkletProcessor): void;

// Frames count samples, so a 96 kHz device would halve their length; averaging brings it back near 48 kHz.
const REDUCTION = Math.max(1, Math.round(sampleRate / 48_000));
const PROCESSOR_NAME = "musica-mathematica-capture";

function isWorkletAttachMessage(message: unknown): message is WorkletAttachMessage {
  return typeof message === "object"
    && message !== null
    && (message as { type?: unknown }).type === "attach-output";
}

function isWorkletCreditMessage(message: unknown): message is WorkletCreditMessage {
  return typeof message === "object"
    && message !== null
    && (message as { type?: unknown }).type === "credits";
}

function isWorkletStopMessage(message: unknown): message is WorkletStopMessage {
  return typeof message === "object"
    && message !== null
    && (message as { type?: unknown }).type === "stop-capture";
}

class CaptureProcessor extends AudioWorkletProcessor {
  private readonly frameSize: 2048 | 4096;
  private readonly hopSize: number;
  private readonly ring: Float32Array;
  private outputPort: MessagePort | null = null;
  private ringIndex = 0;
  private pendingSum = 0;
  private pendingCount = 0;
  private sampleCount = 0;
  private sequence = 0;
  private credits = 0;
  private droppedFrames = 0;
  private accepting = true;
  private endPosted = false;

  constructor(options: AudioWorkletNodeOptions) {
    super(options);
    const requestedFrameSize = options.processorOptions?.frameSize;
    this.frameSize = requestedFrameSize === 4096 ? 4096 : 2048;
    this.hopSize = this.frameSize / 2;
    this.ring = new Float32Array(this.frameSize);
    this.port.onmessage = (event: MessageEvent<unknown>) => {
      if (isWorkletStopMessage(event.data)) {
        this.accepting = false;
        this.postEndMarker();
      } else if (isWorkletAttachMessage(event.data)) {
        this.attachOutput(event.data.port);
      }
    };
  }

  process(inputs: Float32Array[][]): boolean {
    if (!this.accepting) return true;
    const channel = inputs.at(0)?.at(0);
    if (!channel) return true;
    for (let index = 0; index < channel.length; index += 1) {
      this.pendingSum += channel[index];
      this.pendingCount += 1;
      if (this.pendingCount < REDUCTION) continue;
      this.captureSample(this.pendingSum / REDUCTION);
      this.pendingSum = 0;
      this.pendingCount = 0;
    }
    return true;
  }

  private attachOutput(port: MessagePort): void {
    this.outputPort = port;
    this.outputPort.onmessage = (creditEvent: MessageEvent<unknown>) => {
      if (isWorkletCreditMessage(creditEvent.data) && Number.isSafeInteger(creditEvent.data.count)) {
        this.credits += Math.max(0, creditEvent.data.count);
      }
    };
    this.outputPort.start();
    this.postEndMarker();
  }

  private postEndMarker(): void {
    if (this.accepting || this.endPosted || !this.outputPort) return;
    this.endPosted = true;
    const message: WorkerStreamEndMessage = { type: "audio-stream-end", droppedBefore: this.droppedFrames };
    this.outputPort.postMessage(message);
  }

  private captureSample(sample: number): void {
    this.ring[this.ringIndex] = sample;
    this.ringIndex = (this.ringIndex + 1) % this.frameSize;
    this.sampleCount += 1;
    if (!this.isFrameReady()) return;
    this.postFrame();
  }

  private isFrameReady(): boolean {
    return this.sampleCount >= this.frameSize && (this.sampleCount - this.frameSize) % this.hopSize === 0;
  }

  private postFrame(): void {
    const sequence = this.sequence;
    this.sequence += 1;
    if (!this.outputPort || this.credits <= 0) {
      this.droppedFrames += 1;
      return;
    }
    const samples = this.copyFrame();
    const message: WorkerFrameMessage = {
      type: "audio-frame",
      frame: {
        sequence,
        startSample: this.sampleCount - this.frameSize,
        sampleRateHz: sampleRate / REDUCTION,
        samples,
        droppedBefore: this.droppedFrames,
      },
    };
    this.outputPort.postMessage(message, [samples.buffer]);
    this.credits -= 1;
    this.droppedFrames = 0;
  }

  private copyFrame(): Float32Array {
    const samples = new Float32Array(this.frameSize);
    const tailLength = this.frameSize - this.ringIndex;
    samples.set(this.ring.subarray(this.ringIndex));
    if (this.ringIndex > 0) {
      samples.set(this.ring.subarray(0, this.ringIndex), tailLength);
    }
    return samples;
  }
}

registerProcessor(PROCESSOR_NAME, CaptureProcessor);
