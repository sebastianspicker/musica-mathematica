import type { ChangeEvent, ReactElement } from "react";
import { BoundedNumberInput } from "./BoundedNumberInput";

/** Browser-reported audio settings shown to the learner; structurally the analysis layer's safe media settings. */
export type SafeSettingsValues = Readonly<Record<string, number | boolean | undefined>>;

/** What the panel is doing: a file is read or analysed; a capture passes through the last four in order. */
export type AudioPhase = "idle" | "reading" | "analysing" | "preparing" | "permission" | "capturing" | "finishing";

export function FrameSizeControl({
  busy,
  frameSize,
  onChange,
}: Readonly<{
  busy: boolean;
  frameSize: 2048 | 4096;
  onChange: (frameSize: 2048 | 4096) => void;
}>): ReactElement {
  return (
    <label>
      <span>Frame size</span>
      <select disabled={busy} value={frameSize} onChange={(event) => {
        onChange(Number(event.currentTarget.value) as 2048 | 4096);
      }}>
        <option value="2048">2,048 samples · finer in time</option>
        <option value="4096">4,096 samples · finer in frequency</option>
      </select>
    </label>
  );
}

const waitingLabels: Readonly<Record<Exclude<AudioPhase, "idle" | "capturing">, string>> = {
  reading: "Reading the file…",
  analysing: "Analysing…",
  preparing: "Getting ready…",
  permission: "Waiting for permission…",
  finishing: "Working out the result…",
};

export function MicrophoneControls({
  durationSeconds,
  maximumSeconds,
  minimumSeconds,
  onCancel,
  onDurationChange,
  onFinish,
  onStart,
  phase,
  secondsLeft,
  settings,
}: Readonly<{
  durationSeconds: number;
  maximumSeconds: number;
  minimumSeconds: number;
  onCancel: () => void;
  onDurationChange: (durationSeconds: number) => void;
  onFinish: () => void;
  onStart: () => void;
  phase: AudioPhase;
  secondsLeft: number;
  settings: SafeSettingsValues | null;
}>): ReactElement {
  return (
    <>
      <BoundedNumberInput
        disabled={phase !== "idle"}
        label="Length of the capture in seconds"
        maximum={maximumSeconds}
        minimum={minimumSeconds}
        step={1}
        value={durationSeconds}
        onChange={onDurationChange}
      />
      <div className="mm-audio-input__actions">
        {phase === "capturing" ? (
          <button className="mm-primary-action" type="button" onClick={onFinish}>Stop and analyse</button>
        ) : (
          <button className="mm-primary-action" disabled={phase !== "idle"} type="button" onClick={onStart}>
            {phase === "idle" ? `Record ${durationSeconds} s` : waitingLabels[phase]}
          </button>
        )}
        <CancelButton phase={phase} onCancel={onCancel} />
        {phase === "capturing" ? <span className="mm-audio-input__remaining">{secondsLeft} s left</span> : null}
      </div>
      <p>The browser is asked to switch off echo cancellation, noise suppression and automatic gain. What it really does is listed here after you allow the microphone.</p>
      {settings ? <SafeSettings settings={settings} /> : null}
    </>
  );
}

export function FileControls({
  fileSeconds,
  maximumSelectionSeconds,
  onAnalyze,
  onCancel,
  onFileChange,
  onSelectionDurationChange,
  onSelectionStartChange,
  phase,
  selectionDuration,
  selectionStart,
}: Readonly<{
  /** Length of the chosen file, once known. */
  fileSeconds: number | null;
  maximumSelectionSeconds: number;
  onAnalyze: () => void;
  onCancel: () => void;
  onFileChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onSelectionDurationChange: (duration: number) => void;
  onSelectionStartChange: (start: number) => void;
  phase: AudioPhase;
  selectionDuration: number;
  selectionStart: number;
}>): ReactElement {
  const busy = phase !== "idle";
  const limits = selectionLimits(fileSeconds, selectionStart, maximumSelectionSeconds);
  return (
    <>
      <label>
        <span>Audio file, up to 25 MiB and 90 s</span>
        <input accept="audio/*,.wav,.mp3,.m4a,.aac,.ogg,.oga,.opus,.flac,.aif,.aiff,.aifc,.weba,.webm" disabled={busy} type="file" onChange={onFileChange} />
      </label>
      {fileSeconds === null ? null : <p className="mm-audio-input__length">Length of the file: {fileSeconds.toFixed(1)} s</p>}
      <div className="mm-audio-input__range">
        <BoundedNumberInput disabled={busy} label="Start in seconds" maximum={limits.maximumStart} minimum={0} step={0.1} value={selectionStart} onChange={onSelectionStartChange} />
        <BoundedNumberInput disabled={busy} label="Length in seconds" maximum={limits.maximumDuration} minimum={minimumSelectionSeconds} step={0.1} value={selectionDuration} onChange={onSelectionDurationChange} />
      </div>
      <div className="mm-audio-input__actions">
        <button className="mm-primary-action" disabled={busy} type="button" onClick={onAnalyze}>
          {phase === "idle" || phase === "capturing" ? "Analyse this part" : waitingLabels[phase]}
        </button>
        <CancelButton phase={phase} onCancel={onCancel} />
      </div>
    </>
  );
}

const minimumSelectionSeconds = 0.1;
const longestFileSeconds = 90;

/** Limits of the two range fields, in whole tenths of a second inside the file. */
export function selectionLimits(
  fileSeconds: number | null,
  start: number,
  maximumSelectionSeconds: number,
): Readonly<{ maximumStart: number; maximumDuration: number }> {
  const length = fileSeconds ?? longestFileSeconds;
  return {
    maximumStart: Math.max(0, wholeTenths(length - minimumSelectionSeconds)),
    maximumDuration: Math.max(minimumSelectionSeconds, Math.min(maximumSelectionSeconds, wholeTenths(length - start))),
  };
}

// The small addition keeps 3.3 - 1.1 at 2.2 despite rounding errors.
const wholeTenths = (seconds: number): number => Math.floor(seconds * 10 + 1e-6) / 10;

function CancelButton({ onCancel, phase }: Readonly<{ onCancel: () => void; phase: AudioPhase }>): ReactElement | null {
  return phase === "idle" ? null : <button className="mm-secondary-action" type="button" onClick={onCancel}>Cancel</button>;
}

function SafeSettings({ settings }: Readonly<{ settings: SafeSettingsValues }>): ReactElement {
  const entries = Object.entries(settings);
  return (
    <dl className="mm-audio-settings">
      {entries.length === 0 ? <div><dt>Browser report</dt><dd>none</dd></div> : entries.map(([key, value]) => (
        <div key={key}><dt>{humanize(key)}</dt><dd>{typeof value === "boolean" ? (value ? "on" : "off") : String(value)}</dd></div>
      ))}
    </dl>
  );
}

function humanize(value: string): string {
  return value.replace(/([A-Z])/g, (letter) => ` ${letter.toLowerCase()}`).replace(/^./, (character) => character.toUpperCase());
}
