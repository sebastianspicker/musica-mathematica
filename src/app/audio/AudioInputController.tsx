import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type MutableRefObject,
  type ReactElement,
} from "react";
import { AUDIO_ANALYSIS_LIMITS, type SafeMediaSettings } from "../../audio/analysis/contracts";
import type { EvaluationOutput, FactorValue, InputMode, LessonDefinition } from "../../curriculum/contracts";
import {
  analyzeFileSelection,
  readFileLength,
  startMicrophoneAnalysis,
  type AnalysisRequestGate,
} from "./audioInputAnalysis";
import { localAudioToEvaluation, type LocalAudio } from "./mapAudioEvaluation";
import { FileControls, FrameSizeControl, MicrophoneControls, selectionLimits, type AudioPhase } from "../../ui/audio/AudioInputControls";

export type AudioInputControllerProps = Readonly<{
  mode: InputMode;
  lesson: LessonDefinition;
  factors: Readonly<Record<string, FactorValue>>;
  onAnalysis: (evaluation: EvaluationOutput | null) => void;
  /** True from the start of a capture or analysis until it ends, also when it is cancelled. */
  onBusyChange?: (busy: boolean) => void;
  /** Called before the microphone opens, so the lesson's own sound can stop. */
  onCaptureStart?: () => void;
}>;

const nothingAnalysed = "Nothing analysed yet.";

export function AudioInputController({ mode, lesson, factors, onAnalysis, onBusyChange, onCaptureStart }: AudioInputControllerProps): ReactElement | null {
  const cleanupRef = useRef<(() => void) | null>(null);
  const requestVersionRef = useRef(0);
  const fileRef = useRef<File | null>(null);
  const finishCaptureRef = useRef<(() => void) | null>(null);
  const [durationSeconds, setDurationSeconds] = useState(8);
  const [fileSeconds, setFileSeconds] = useState<number | null>(null);
  const [selectionStart, setSelectionStart] = useState(0);
  const [selectionDuration, setSelectionDuration] = useState(defaultSelectionSeconds);
  const [frameSize, setFrameSize] = useState<2048 | 4096>(2048);
  const [status, setStatus] = useState(nothingAnalysed);
  const [phase, setPhase] = useState<AudioPhase>("idle");
  const [audio, setAudio] = useState<LocalAudio | null>(null);
  const [settings, setSettings] = useState<SafeMediaSettings | null>(null);
  const secondsLeft = useSecondsLeft(phase === "capturing", durationSeconds);
  const busy = phase !== "idle";
  const analysisState = { setAudio, setPhase, setStatus };

  // A changed onset threshold or metre family is applied to the numbers already taken from the same audio.
  useEffect(() => {
    onAnalysis(audio ? localAudioToEvaluation(audio, { lesson, factors }) : null);
  }, [audio, factors, lesson, onAnalysis]);

  useEffect(() => {
    if (!busy) return;
    onBusyChange?.(true);
    return () => onBusyChange?.(false);
  }, [busy, onBusyChange]);

  useEffect(() => {
    cancelPendingAnalysis(requestVersionRef, cleanupRef);
    // The file input unmounts with the mode, so the selection must not outlive it.
    fileRef.current = null;
    setFileSeconds(null);
    setSelectionStart(0);
    setSelectionDuration(defaultSelectionSeconds);
    setPhase("idle");
    setSettings(null);
    setStatus(nothingAnalysed);
    setAudio(null);
    return () => {
      cancelPendingAnalysis(requestVersionRef, cleanupRef);
    };
  }, [mode]);

  if (mode === "synthetic") return null;

  function discardAnalysis(nextStatus: string): void {
    cancelPendingAnalysis(requestVersionRef, cleanupRef);
    setPhase("idle");
    setAudio(null);
    setStatus(nextStatus);
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.currentTarget.files?.[0] ?? null;
    fileRef.current = file;
    setFileSeconds(null);
    setSelectionStart(0);
    if (!file) {
      discardAnalysis("No file chosen.");
      return;
    }
    void readFileLength({ file, gate: beginAnalysisRequest(requestVersionRef, cleanupRef), state: analysisState }).then((seconds) => {
      if (seconds === null) return;
      setFileSeconds(seconds);
      setSelectionDuration(Math.min(defaultSelectionSeconds, maximumDuration(seconds, 0)));
    });
  }

  function beginMicrophoneCapture(): void {
    finishCaptureRef.current = null;
    void startMicrophoneAnalysis({
      durationSeconds,
      frameSize,
      gate: beginAnalysisRequest(requestVersionRef, cleanupRef),
      onCapturing: (finishEarly) => { finishCaptureRef.current = finishEarly; },
      onCaptureStart,
      state: analysisState,
      setSettings,
    });
  }

  function beginFileAnalysis(): void {
    void analyzeFileSelection({
      file: fileRef.current,
      frameSize,
      gate: beginAnalysisRequest(requestVersionRef, cleanupRef),
      selectionDuration,
      selectionStart,
      state: analysisState,
    });
  }

  return (
    <section
      aria-busy={busy}
      className="mm-audio-input"
      data-state={busy ? "busy" : "idle"}
      aria-labelledby="mm-audio-input-heading"
    >
      <div className="mm-audio-input__heading">
        <h2 id="mm-audio-input-heading">Analyse your own sound</h2>
        <strong>Uncalibrated</strong>
      </div>
      <p className="mm-audio-input__boundary">
        The audio never leaves this browser and is not stored, and neither is the name of a file. Only the results can go into a run. Levels are uncalibrated; pitch, chord, tempo and metre are guesses to check.
      </p>
      <FrameSizeControl
        busy={busy}
        frameSize={frameSize}
        onChange={(next) => {
          setFrameSize(next);
          discardAnalysis("Frame size changed. Analyse again.");
        }}
      />

      {mode === "microphone" ? (
        <MicrophoneControls
          durationSeconds={durationSeconds}
          maximumSeconds={AUDIO_ANALYSIS_LIMITS.maximumMicrophoneSeconds}
          minimumSeconds={AUDIO_ANALYSIS_LIMITS.minimumMicrophoneSeconds}
          onCancel={() => discardAnalysis(cancelled)}
          onDurationChange={(next) => {
            setDurationSeconds(next);
            discardAnalysis("Length changed. Record again.");
          }}
          onFinish={() => finishCaptureRef.current?.()}
          onStart={beginMicrophoneCapture}
          phase={phase}
          secondsLeft={secondsLeft}
          settings={settings}
        />
      ) : (
        <FileControls
          fileSeconds={fileSeconds}
          maximumSelectionSeconds={AUDIO_ANALYSIS_LIMITS.maximumSelectionSeconds}
          onAnalyze={beginFileAnalysis}
          onCancel={() => discardAnalysis(cancelled)}
          onFileChange={chooseFile}
          onSelectionDurationChange={(next) => {
            setSelectionDuration(next);
            discardAnalysis(rangeChanged);
          }}
          onSelectionStartChange={(next) => {
            setSelectionStart(next);
            setSelectionDuration((current) => Math.min(current, maximumDuration(fileSeconds, next)));
            discardAnalysis(rangeChanged);
          }}
          phase={phase}
          selectionDuration={selectionDuration}
          selectionStart={selectionStart}
        />
      )}
      <p className="mm-audio-input__status" role="status">{status}</p>
    </section>
  );
}

const defaultSelectionSeconds = 10;
const cancelled = "Cancelled. Nothing was kept.";
const rangeChanged = "Part changed. Analyse again.";

function maximumDuration(fileSeconds: number | null, start: number): number {
  return selectionLimits(fileSeconds, start, AUDIO_ANALYSIS_LIMITS.maximumSelectionSeconds).maximumDuration;
}

/** Whole seconds until the capture ends by itself. */
function useSecondsLeft(active: boolean, durationSeconds: number): number {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!active) return;
    const startedAt = performance.now();
    setElapsed(0);
    const timer = setInterval(() => setElapsed((performance.now() - startedAt) / 1000), 250);
    return () => clearInterval(timer);
  }, [active]);
  return Math.max(0, Math.ceil(durationSeconds - elapsed));
}

function cancelPendingAnalysis(
  requestVersionRef: MutableRefObject<number>,
  cleanupRef: MutableRefObject<(() => void) | null>,
): void {
  requestVersionRef.current += 1;
  const cleanup = cleanupRef.current;
  cleanupRef.current = null;
  cleanup?.();
}

function beginAnalysisRequest(
  requestVersionRef: MutableRefObject<number>,
  cleanupRef: MutableRefObject<(() => void) | null>,
): AnalysisRequestGate {
  cancelPendingAnalysis(requestVersionRef, cleanupRef);
  const requestVersion = requestVersionRef.current;
  const isCurrent = (): boolean => requestVersionRef.current === requestVersion;
  return {
    isCurrent,
    registerCleanup: (cleanup) => {
      if (!isCurrent()) {
        cleanup();
        return;
      }
      cleanupRef.current = cleanup;
    },
    clearCleanup: (cleanup) => {
      if (isCurrent() && cleanupRef.current === cleanup) cleanupRef.current = null;
    },
  };
}
