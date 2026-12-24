import {
  AUDIO_ANALYSIS_LIMITS,
  AudioInputError,
  type AnalysisRange,
  type AudioProvenance,
  validateAnalysisRange,
} from "../analysis/contracts";

export type DecodedSelection = Readonly<{
  samples: Float32Array;
  provenance: AudioProvenance;
}>;

type AudioDecoder = Readonly<{
  decodeAudioData(audioData: ArrayBuffer): Promise<AudioBuffer>;
}>;

type AudioFile = Pick<File, "type" | "size" | "arrayBuffer"> & Partial<Pick<File, "name">>;

export type AudioMetadataProbe = (
  file: AudioFile,
  signal?: AbortSignal,
) => Promise<number>;

export type DecodeAudioSelectionOptions = Readonly<{
  metadataProbe?: AudioMetadataProbe;
  signal?: AbortSignal;
}>;

const metadataTimeoutMilliseconds = 10_000;

// Some systems report no type, or a video container, for plain audio files.
const ambiguousMediaTypes = ["", "video/mp4", "video/ogg"];
const audioExtensions = ["wav", "mp3", "m4a", "aac", "ogg", "oga", "opus", "flac", "aif", "aiff", "aifc", "weba", "webm"];

/** The name is read only for its extension. */
export function validateAudioFile(file: Pick<AudioFile, "type" | "size" | "name">): void {
  if (!hasAudioType(file)) throw new AudioInputError("invalid-file-type", "Choose an audio file, for example WAV, MP3 or M4A.");
  if (!Number.isSafeInteger(file.size) || file.size <= 0 || file.size > AUDIO_ANALYSIS_LIMITS.maximumFileBytes) {
    throw new AudioInputError(
      "file-too-large",
      `The file must not be empty or larger than ${AUDIO_ANALYSIS_LIMITS.maximumFileBytes / (1024 * 1024)} MiB.`,
    );
  }
}

function hasAudioType(file: Pick<AudioFile, "type" | "name">): boolean {
  const type = file.type.toLowerCase();
  if (type.startsWith("audio/")) return true;
  const extension = file.name?.split(".").at(-1)?.toLowerCase() ?? "";
  return ambiguousMediaTypes.includes(type) && audioExtensions.includes(extension);
}

/** Channel count from a WAV or AIFF header; null for every other format. */
export function headerChannelCount(encoded: ArrayBuffer): number | null {
  const view = new DataView(encoded);
  if (view.byteLength < 12) return null;
  const tag = (offset: number): string => String.fromCharCode(...new Uint8Array(encoded, offset, 4));
  const isWav = tag(0) === "RIFF" && tag(8) === "WAVE";
  const isAiff = tag(0) === "FORM" && (tag(8) === "AIFF" || tag(8) === "AIFC");
  if (!isWav && !isAiff) return null;
  for (let offset = 12; offset + 12 <= view.byteLength;) {
    if (isWav && tag(offset) === "fmt ") return view.getUint16(offset + 10, true);
    if (isAiff && tag(offset) === "COMM") return view.getUint16(offset + 8, false);
    const chunkSize = view.getUint32(offset + 4, isWav);
    offset += 8 + chunkSize + chunkSize % 2;
  }
  return null;
}

function validateChannelCount(channelCount: number | null): void {
  if (channelCount !== null && channelCount > AUDIO_ANALYSIS_LIMITS.maximumFileChannels) {
    throw new AudioInputError(
      "too-many-channels",
      `The file has ${channelCount} channels. Use a file with up to ${AUDIO_ANALYSIS_LIMITS.maximumFileChannels}, for example a stereo mix.`,
    );
  }
}

export async function decodeAudioSelection(
  file: AudioFile,
  decoder: AudioDecoder,
  range: AnalysisRange,
  options: DecodeAudioSelectionOptions = {},
): Promise<DecodedSelection> {
  validateAudioFile(file);
  try {
    throwIfAborted(options.signal);
    const metadataDuration = await (options.metadataProbe ?? probeAudioDuration)(file, options.signal);
    validateDecodedDuration(metadataDuration);
    throwIfAborted(options.signal);
    const encoded = await file.arrayBuffer();
    throwIfAborted(options.signal);
    // Decoding many channels can take hundreds of megabytes, so the header is checked first.
    validateChannelCount(headerChannelCount(encoded));
    const decoded = await decoder.decodeAudioData(encoded);
    throwIfAborted(options.signal);
    validateDecodedDuration(decoded.duration);
    validateChannelCount(decoded.numberOfChannels);
    // The decoder may return slightly less than the length shown to the learner; the range then ends with the audio.
    const decodedEnd = range.endSeconds <= metadataDuration + 1e-6 ? Math.min(range.endSeconds, decoded.duration) : range.endSeconds;
    const validatedRange = validateAnalysisRange({ startSeconds: range.startSeconds, endSeconds: decodedEnd }, decoded.duration);
    const startFrame = Math.floor(validatedRange.startSeconds * decoded.sampleRate);
    // Rounding start and end separately can add one frame beyond the selection limit.
    const endFrame = Math.min(
      decoded.length,
      Math.ceil(validatedRange.endSeconds * decoded.sampleRate),
      startFrame + Math.floor(AUDIO_ANALYSIS_LIMITS.maximumSelectionSeconds * decoded.sampleRate),
    );
    const samples = new Float32Array(endFrame - startFrame);
    for (let channel = 0; channel < decoded.numberOfChannels; channel += 1) {
      const channelSamples = decoded.getChannelData(channel);
      for (let frame = startFrame; frame < endFrame; frame += 1) {
        samples[frame - startFrame] += channelSamples[frame] / decoded.numberOfChannels;
      }
    }
    return Object.freeze({
      samples,
      provenance: Object.freeze({
        source: "file" as const,
        sampleRateHz: decoded.sampleRate,
        channelCount: decoded.numberOfChannels,
        decodedDurationSeconds: decoded.duration,
        analyzedRange: validatedRange,
        calibration: "uncalibrated" as const,
      }),
    });
  } catch (error) {
    if (error instanceof AudioInputError) throw error;
    throw new AudioInputError("decode-failed", "The browser could not read this file. Try another format, for example WAV.");
  }
}

export function probeAudioDuration(
  file: AudioFile,
  signal?: AbortSignal,
): Promise<number> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }

    let settled = false;
    const objectUrl = URL.createObjectURL(file as Blob);
    const audio = document.createElement("audio");
    const timeout = setTimeout(() => {
      settle(() => reject(new AudioInputError(
        "decode-failed",
        "Reading the length of this file took too long. Try another format, for example WAV.",
      )));
    }, metadataTimeoutMilliseconds);

    const cleanup = (): void => {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", onAbort);
      audio.removeEventListener("loadedmetadata", onLoadedMetadata);
      audio.removeEventListener("error", onError);
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      URL.revokeObjectURL(objectUrl);
    };
    const settle = (finish: () => void): void => {
      if (settled) return;
      settled = true;
      cleanup();
      finish();
    };
    const onAbort = (): void => {
      settle(() => reject(abortError()));
    };
    const onLoadedMetadata = (): void => {
      const duration = audio.duration;
      settle(() => resolve(duration));
    };
    const onError = (): void => {
      settle(() => reject(new AudioInputError(
        "decode-failed",
        "The browser could not read this file. Try another format, for example WAV.",
      )));
    };

    signal?.addEventListener("abort", onAbort, { once: true });
    audio.addEventListener("loadedmetadata", onLoadedMetadata, { once: true });
    audio.addEventListener("error", onError, { once: true });
    audio.preload = "metadata";
    audio.src = objectUrl;
    audio.load();
  });
}

function validateDecodedDuration(duration: number): void {
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new AudioInputError("decode-failed", "The browser could not find the length of this file. Try another format, for example WAV.");
  }
  if (duration > AUDIO_ANALYSIS_LIMITS.maximumDecodedSeconds) {
    throw new AudioInputError(
      "decoded-audio-too-long",
      `The file is longer than ${AUDIO_ANALYSIS_LIMITS.maximumDecodedSeconds} s. Shorten it first.`,
    );
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

function abortError(): DOMException {
  return new DOMException("Audio analysis was cancelled.", "AbortError");
}
