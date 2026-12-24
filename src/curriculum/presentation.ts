import type { FactorValue } from "./contracts";

/**
 * What a lesson looks and sounds like, as plain data. Domains compute it from their own model,
 * `src/ui/figures` draws it and `src/app/playback` plays it. Nothing here is stored: a recorded run is
 * drawn again from its stored factors.
 */
type Factors = Readonly<Record<string, FactorValue>>;

export type FigureAxis = Readonly<{
  label: string;
  unit: string | null;
  min: number;
  max: number;
  /** Positions worth a label; without them the drawing chooses round numbers. */
  ticks?: readonly number[];
}>;

export type FigureMark = Readonly<{ at: number; label: string }>;
export type FigurePoint = Readonly<{ x: number; y: number }>;

/** Positions are turns: 0 is twelve o'clock and values grow clockwise. */
export type CircleFigure = Readonly<{
  kind: "circle";
  /** Equal divisions drawn on the circle, or null for a continuous one. */
  steps: number | null;
  stepLabels?: readonly string[];
  groups: readonly Readonly<{
    label: string;
    /** The result of the run, or the fixed material it started from. */
    role: "result" | "source";
    shape: "polygon" | "hand";
    positions: readonly number[];
  }>[];
  /** Signed shortest way from one position to another. */
  arc?: Readonly<{ from: number; turns: number; label: string }>;
}>;

export type LanesFigure = Readonly<{
  kind: "lanes";
  time: FigureAxis;
  lanes: readonly Readonly<{
    label: string;
    /** `weight` from 0 to 1 is the drawn height; `muted` marks an event the model leaves out. */
    events: readonly Readonly<{ at: number; weight: number; muted?: boolean }>[];
    threshold?: number;
  }>[];
  /** Durations worth naming, drawn as brackets under the lanes. */
  spans?: readonly Readonly<{ from: number; to: number; label: string }>[];
}>;

export type StemsFigure = Readonly<{
  kind: "stems";
  x: FigureAxis;
  y: FigureAxis;
  series: readonly Readonly<{
    label: string;
    stems: readonly Readonly<{ x: number; y: number; label?: string }>[];
  }>[];
  markers?: readonly FigureMark[];
  /** A stretch of the axis to enlarge, for stems too close together to tell apart on the whole axis. */
  zoom?: Readonly<{ center: number; reach: number; label: string }>;
}>;

export type RulerFigure = Readonly<{
  kind: "ruler";
  axis: FigureAxis;
  /** The grid of available steps. */
  grid: Readonly<{ label: string; positions: readonly number[] }>;
  target: FigureMark;
  nearest?: FigureMark;
  /** Half-width of an enlarged window around the target, for errors too small to see on the full axis. */
  zoom?: number;
}>;

export type LatticeFigure = Readonly<{
  kind: "lattice";
  /** Coordinates on a unit grid; the drawing scales them. */
  nodes: readonly Readonly<{ id: string; x: number; y: number; label: string }>[];
  /** Pitch classes at the corners of the chord triangles, on the same grid. */
  corners?: readonly Readonly<{ x: number; y: number; label: string }>[];
  edges: readonly Readonly<{ from: string; to: string; label: string }>[];
  path: readonly string[];
  moves: readonly Readonly<{ from: string; to: string; semitones: number }>[];
}>;

export type StripFigure = Readonly<{
  kind: "strip";
  /** A cell of 0 or 1 names its state by index. The drawing puts state 1 on top. */
  states: readonly [string, string];
  cells: readonly (0 | 1)[];
  companion:
    /** Probabilities of the next state; rows and columns start with state 1. */
    | Readonly<{ type: "matrix"; rows: readonly (readonly number[])[] }>
    /** Shares of state 1. */
    | Readonly<{ type: "share"; expected: number; observed: number }>
    | Readonly<{ type: "curve"; x: FigureAxis; y: FigureAxis; points: readonly FigurePoint[]; at: FigurePoint }>;
}>;

export type CurveFigure = Readonly<{
  kind: "curve";
  x: FigureAxis;
  y: FigureAxis;
  series: readonly Readonly<{ label: string; points: readonly FigurePoint[] }>[];
  /** Final positions of the oscillators, in turns. */
  phases?: Readonly<{ label: string; positions: readonly number[] }>;
}>;

export type DotsFigure = Readonly<{
  kind: "dots";
  axis: FigureAxis;
  values: readonly number[];
  center: FigureMark;
  interval: Readonly<{ from: number; to: number; label: string }>;
  reference?: FigureMark;
}>;

export type FigureSpec = Readonly<{
  /** One or two sentences for people who cannot see the drawing. */
  description: string;
  /**
   * Links playback to the drawing's main axis (seconds, turns, cells): the playhead stands at
   * `time / secondsPerUnit`, wrapped at `loop` when given. Absent when the drawing does not move with time.
   */
  timing?: Readonly<{ secondsPerUnit: number; loop?: number }>;
}> & (
  | CircleFigure | LanesFigure | StemsFigure | RulerFigure | LatticeFigure | StripFigure | CurveFigure | DotsFigure
);
export type FigureKind = FigureSpec["kind"];

export type SoundEvent = Readonly<{
  /** Seconds from the start of playback. */
  at: number;
  duration: number;
  frequencyHz: number;
  /** Relative level from 0 to 1; the player applies the volume and a hard ceiling. */
  gain: number;
  /** A note has a short attack and release; overlapping grains fade over their whole length and sum to a steady sound. */
  shape?: "note" | "grain";
}>;

export type LessonSound =
  | Readonly<{ events: readonly SoundEvent[]; description: string }>
  | Readonly<{ events: null; reason: string }>;

export type LessonPresentation = Readonly<{
  figure: (factors: Factors) => FigureSpec;
  sound: (factors: Factors, seconds: number) => LessonSound;
}>;

/** Audible range the player accepts; a model value outside it must be left silent, not transposed. */
export const audibleRangeHz = { min: 30, max: 12_000 } as const;
/** Upper bound for one lesson's score, so a dense setting cannot flood the audio thread. */
export const maximumSoundEvents = 1_200;

/** Rejects a drawing or score that carries a non-finite number, directly or inside its text. */
export function assertFinitePresentation(value: unknown, path = "presentation"): void {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError(`${path} must be finite.`);
    return;
  }
  if (typeof value === "string") {
    if (/\b(?:NaN|Infinity|undefined)\b/.test(value)) throw new TypeError(`${path} contains a missing value.`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) => { assertFinitePresentation(entry, `${path}[${index}]`); });
    return;
  }
  if (typeof value === "object" && value !== null) {
    for (const [key, entry] of Object.entries(value)) assertFinitePresentation(entry, `${path}.${key}`);
  }
}

/** Keeps a score playable: ordered, inside the playback window, audible and bounded in number. */
export function assertPlayableSound(sound: LessonSound, seconds: number): void {
  assertFinitePresentation(sound, "sound");
  if (sound.events === null) return;
  if (sound.events.length > maximumSoundEvents) throw new RangeError(`A lesson may schedule at most ${maximumSoundEvents} sound events.`);
  let previous = 0;
  for (const event of sound.events) {
    if (event.at < previous || event.at >= seconds) throw new RangeError("Sound events must be ordered and start inside the playback window.");
    if (event.duration <= 0 || event.gain < 0 || event.gain > 1) throw new RangeError("Sound events need a positive duration and a gain from 0 to 1.");
    if (event.frequencyHz < audibleRangeHz.min || event.frequencyHz > audibleRangeHz.max) throw new RangeError("Sound events must stay in the audible range.");
    previous = event.at;
  }
}
