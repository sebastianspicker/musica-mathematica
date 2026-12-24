import {
  AUDIO_ANALYSIS_LIMITS,
  AudioInputError,
  type SafeMediaSettings,
  validateMicrophoneDuration,
} from "../analysis/contracts";

type MediaDevicesLike = Readonly<{
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream>;
}>;

type BrowserNavigator = Readonly<{
  mediaDevices?: Partial<MediaDevicesLike>;
}>;

/** "finished" is the learner ending the capture early to keep it; "stopped" throws it away. */
export type MicrophoneEndReason = "deadline" | "finished" | "disconnected" | "stopped";

export type MicrophoneSession = Readonly<{
  stream: MediaStream;
  settings: SafeMediaSettings;
  calibration: "uncalibrated";
  ended: Promise<MicrophoneEndReason>;
  /** Ends the capture and keeps what was recorded so far. */
  end(reason: "finished" | "disconnected"): void;
  /** Ends the capture and discards it. */
  stop(): void;
}>;

export type MicrophoneRequest = Readonly<{
  /** The UI must set this only inside the user's click/keyboard handler. */
  userInitiated: boolean;
  durationSeconds: number;
  secureContext?: boolean;
  mediaDevices?: MediaDevicesLike;
  scheduleStop?: (callback: () => void, milliseconds: number) => ReturnType<typeof setTimeout>;
  cancelScheduledStop?: (handle: ReturnType<typeof setTimeout>) => void;
}>;

export function sanitizeMediaTrackSettings(settings: MediaTrackSettings): SafeMediaSettings {
  const safe: {
    sampleRate?: number;
    sampleSize?: number;
    channelCount?: number;
    echoCancellation?: boolean;
    autoGainControl?: boolean;
    noiseSuppression?: boolean;
    latency?: number;
  } = {};
  if (typeof settings.sampleRate === "number") safe.sampleRate = settings.sampleRate;
  if (typeof settings.sampleSize === "number") safe.sampleSize = settings.sampleSize;
  if (typeof settings.channelCount === "number") safe.channelCount = settings.channelCount;
  if (typeof settings.echoCancellation === "boolean") safe.echoCancellation = settings.echoCancellation;
  if (typeof settings.autoGainControl === "boolean") safe.autoGainControl = settings.autoGainControl;
  if (typeof settings.noiseSuppression === "boolean") safe.noiseSuppression = settings.noiseSuppression;
  const browserAudioSettings = settings as MediaTrackSettings & { latency?: unknown };
  if (typeof browserAudioSettings.latency === "number") safe.latency = browserAudioSettings.latency;
  return Object.freeze(safe);
}

export async function startMicrophoneSession(request: MicrophoneRequest): Promise<MicrophoneSession> {
  assertMicrophoneAvailable(request);
  const stream = await availableMediaDevices(request).getUserMedia(microphoneConstraints());
  const audioTrack = requireAudioTrack(stream);
  return createMicrophoneSession(stream, audioTrack, request);
}

/** Checks what can be known before asking for permission, so nothing is set up in vain. */
export function assertMicrophoneAvailable(request: MicrophoneRequest): void {
  if (!request.userInitiated) throw new AudioInputError("user-gesture-required", "Microphone capture must start from a user gesture.");
  if (!(request.secureContext ?? globalThis.isSecureContext)) throw new AudioInputError("insecure-context", "The microphone works only on a secure page (https). Use a file instead.");
  validateMicrophoneDuration(request.durationSeconds);
  availableMediaDevices(request);
}

function availableMediaDevices(request: MicrophoneRequest): MediaDevicesLike {
  const browser = globalThis as { navigator?: BrowserNavigator };
  const mediaDevices = request.mediaDevices ?? browser.navigator?.mediaDevices;
  if (!mediaDevices || typeof mediaDevices.getUserMedia !== "function") {
    throw new AudioInputError("insecure-context", "This browser does not offer a microphone here. Use a file instead.");
  }
  return mediaDevices as MediaDevicesLike;
}

function microphoneConstraints(): MediaStreamConstraints {
  return { audio: { autoGainControl: false, echoCancellation: false, noiseSuppression: false }, video: false };
}

function requireAudioTrack(stream: MediaStream): MediaStreamTrack {
  const audioTrack = stream.getAudioTracks().at(0);
  if (!audioTrack) {
    stopTracks(stream);
    throw new AudioInputError("decode-failed", "The microphone delivered no sound track.");
  }
  return audioTrack;
}

function createMicrophoneSession(stream: MediaStream, audioTrack: MediaStreamTrack, request: MicrophoneRequest): MicrophoneSession {
  const scheduleStop = request.scheduleStop ?? globalThis.setTimeout.bind(globalThis);
  const cancelScheduledStop = request.cancelScheduledStop ?? globalThis.clearTimeout.bind(globalThis);
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let resolveEnded: (reason: MicrophoneEndReason) => void = () => undefined;
  const ended = new Promise<MicrophoneEndReason>((resolve) => {
    resolveEnded = resolve;
  });
  const finish = (reason: MicrophoneEndReason) => {
    if (stopped) return;
    stopped = true;
    if (timer !== undefined) cancelScheduledStop(timer);
    stopTracks(stream);
    resolveEnded(reason);
  };
  const stop = () => {
    finish("stopped");
  };
  // Unplugging the device or revoking permission ends the track before the deadline.
  audioTrack.onended = () => {
    finish("disconnected");
  };
  timer = scheduleStop(
    () => {
      finish("deadline");
    },
    Math.min(request.durationSeconds, AUDIO_ANALYSIS_LIMITS.maximumMicrophoneSeconds) * 1000,
  );
  return Object.freeze({
    stream,
    settings: sanitizeMediaTrackSettings(audioTrack.getSettings()),
    calibration: "uncalibrated" as const,
    ended,
    end: finish,
    stop,
  });
}

function stopTracks(stream: MediaStream): void { stream.getTracks().forEach((track) => track.stop()); }
