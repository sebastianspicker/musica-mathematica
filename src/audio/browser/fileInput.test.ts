import { afterEach, describe, expect, it, vi } from "vitest";
import { AudioInputError } from "../analysis/contracts";
import { decodeAudioSelection, headerChannelCount, probeAudioDuration } from "./fileInput";

const file = { type: "audio/wav", size: 1024, arrayBuffer: async () => new ArrayBuffer(8) };
const metadataAt = (duration: number) => ({ metadataProbe: async () => duration });

function decoderFor(duration: number, sampleRate = 100) {
  const length = Math.round(duration * sampleRate);
  return {
    decodeAudioData: async () => ({
      duration,
      sampleRate,
      length,
      numberOfChannels: 1,
      getChannelData: () => new Float32Array(length),
    }) as unknown as AudioBuffer,
  };
}

/** Header with an extra odd-sized chunk before the format, as some editors write. */
function chunkedHeader(form: string, kind: string, formatChunk: string, littleEndian: boolean, writeChannels: (view: DataView, body: number) => void): ArrayBuffer {
  const buffer = new ArrayBuffer(60);
  const view = new DataView(buffer);
  const text = (offset: number, value: string) => Array.from(value).forEach((letter, index) => view.setUint8(offset + index, letter.charCodeAt(0)));
  text(0, form);
  text(8, kind);
  text(12, "LIST");
  view.setUint32(16, 3, littleEndian);
  text(24, formatChunk);
  view.setUint32(28, 18, littleEndian);
  writeChannels(view, 32);
  return buffer;
}

function wavHeader(channels: number): ArrayBuffer {
  return chunkedHeader("RIFF", "WAVE", "fmt ", true, (view, body) => view.setUint16(body + 2, channels, true));
}

function aiffHeader(channels: number): ArrayBuffer {
  return chunkedHeader("FORM", "AIFF", "COMM", false, (view, body) => view.setUint16(body, channels, false));
}

describe("decodeAudioSelection", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("rejects overlong metadata before reading or decoding the file", async () => {
    const arrayBuffer = vi.fn(file.arrayBuffer);
    const decodeAudioData = vi.fn(decoderFor(90.01).decodeAudioData);
    const rejection = decodeAudioSelection(
      { ...file, arrayBuffer },
      { decodeAudioData },
      { startSeconds: 0, endSeconds: 10 },
      metadataAt(90.01),
    );

    await expect(rejection).rejects.toBeInstanceOf(AudioInputError);
    await expect(rejection).rejects.toMatchObject({ code: "decoded-audio-too-long" });
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(decodeAudioData).not.toHaveBeenCalled();
  });

  it("retains the decoded-duration check after a safe metadata result", async () => {
    const rejection = decodeAudioSelection(
      file,
      decoderFor(90.01),
      { startSeconds: 0, endSeconds: 10 },
      metadataAt(90),
    );

    await expect(rejection).rejects.toMatchObject({ code: "decoded-audio-too-long" });
  });

  it("accepts decoded audio of exactly 90 seconds", async () => {
    const decoded = await decodeAudioSelection(
      file,
      decoderFor(90),
      { startSeconds: 0, endSeconds: 10 },
      metadataAt(90),
    );

    expect(decoded.provenance.source).toBe("file");
    expect(decoded.provenance.decodedDurationSeconds).toBe(90);
    expect(decoded.samples).toHaveLength(1000);
  });

  it("keeps a maximum-length selection with a fractional start within the limit", async () => {
    const decoded = await decodeAudioSelection(
      file,
      decoderFor(40, 44_100),
      { startSeconds: 0.7, endSeconds: 30.7 },
      metadataAt(40),
    );

    expect(decoded.samples.length).toBeLessThanOrEqual(30 * 44_100);
  });

  it("ends the range with the audio when the decoder returns less than the announced length", async () => {
    const decoded = await decodeAudioSelection(file, decoderFor(2.95), { startSeconds: 0, endSeconds: 3 }, metadataAt(3));
    expect(decoded.provenance.analyzedRange).toEqual({ startSeconds: 0, endSeconds: 2.95 });
    await expect(decodeAudioSelection(file, decoderFor(3), { startSeconds: 0, endSeconds: 10 }, metadataAt(3)))
      .rejects.toThrow("The audio is 3.0 s long");
  });

  it.each([["WAV", wavHeader], ["AIFF", aiffHeader]])("refuses a %s file with more than 8 channels before decoding it", async (_, header) => {
    expect(headerChannelCount(header(2))).toBe(2);
    const decodeAudioData = vi.fn(decoderFor(1).decodeAudioData);
    const decode = (channels: number) => decodeAudioSelection(
      { ...file, arrayBuffer: async () => header(channels) }, { decodeAudioData }, { startSeconds: 0, endSeconds: 1 }, metadataAt(1),
    );
    await expect(decode(32)).rejects.toMatchObject({ code: "too-many-channels" });
    expect(decodeAudioData).not.toHaveBeenCalled();
    await expect(decode(8)).resolves.toBeDefined();
  });

  it("reads no channel count from other or damaged files", () => {
    expect(headerChannelCount(new ArrayBuffer(4))).toBeNull();
    expect(headerChannelCount(new ArrayBuffer(64))).toBeNull();
    expect(headerChannelCount(wavHeader(2).slice(0, 26))).toBeNull();
  });

  it("does not read or decode after cancellation during metadata probing", async () => {
    const controller = new AbortController();
    const arrayBuffer = vi.fn(file.arrayBuffer);
    const decodeAudioData = vi.fn(decoderFor(1).decodeAudioData);
    const rejection = decodeAudioSelection(
      { ...file, arrayBuffer },
      { decodeAudioData },
      { startSeconds: 0, endSeconds: 1 },
      {
        signal: controller.signal,
        metadataProbe: async () => {
          controller.abort();
          return 1;
        },
      },
    );

    await expect(rejection).rejects.toBeInstanceOf(AudioInputError);
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(decodeAudioData).not.toHaveBeenCalled();
  });
});

describe("probeAudioDuration", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("loads only metadata and releases the object URL", async () => {
    const listeners = new Map<string, () => void>();
    let duration = 90;
    const pause = vi.fn();
    const removeAttribute = vi.fn(() => { duration = Number.NaN; });
    const load = vi.fn(() => { listeners.get("loadedmetadata")?.(); });
    const audio = {
      get duration() { return duration; },
      preload: "",
      src: "",
      addEventListener: (type: string, listener: () => void) => { listeners.set(type, listener); },
      removeEventListener: (type: string) => { listeners.delete(type); },
      pause,
      removeAttribute,
      load,
    } as unknown as HTMLAudioElement;
    const createObjectURL = vi.fn(() => "blob:audio-metadata");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("document", { createElement: vi.fn(() => audio) });
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });

    await expect(probeAudioDuration(file)).resolves.toBe(90);

    expect(audio.preload).toBe("metadata");
    expect(audio.src).toBe("blob:audio-metadata");
    expect(pause).toHaveBeenCalledOnce();
    expect(removeAttribute).toHaveBeenCalledWith("src");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:audio-metadata");
  });

  it("releases the media element and object URL when cancelled", async () => {
    const listeners = new Map<string, () => void>();
    const pause = vi.fn();
    const removeAttribute = vi.fn();
    const audio = {
      duration: Number.NaN,
      preload: "",
      src: "",
      addEventListener: (type: string, listener: () => void) => { listeners.set(type, listener); },
      removeEventListener: (type: string) => { listeners.delete(type); },
      pause,
      removeAttribute,
      load: vi.fn(),
    } as unknown as HTMLAudioElement;
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("document", { createElement: vi.fn(() => audio) });
    vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:audio-metadata"), revokeObjectURL });
    const controller = new AbortController();

    const probing = probeAudioDuration(file, controller.signal);
    controller.abort();

    await expect(probing).rejects.toMatchObject({ name: "AbortError" });
    expect(pause).toHaveBeenCalledOnce();
    expect(removeAttribute).toHaveBeenCalledWith("src");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:audio-metadata");
    expect(listeners).toEqual(new Map());
  });
});
