/** Draws one or two runs of a lesson from the lesson's own figure data. */
import { useSyncExternalStore, type ReactElement } from "react";
import type { FigureKind, FigureSpec } from "../../curriculum/presentation";
import { measuresFor, round, type FigureRun, type Measures, type SpecOf } from "./geometry";
import { drawCircle, drawLattice } from "./spatialFigures";
import { drawCurve, drawLanes, drawStrip } from "./timeFigures";
import type { Drawing, PanelArea } from "./types";
import { drawDots, drawRuler, drawStems } from "./valueFigures";

/** Current playback time in seconds, or null while there is nothing to show. */
export type PlayheadSource = Readonly<{ subscribe: (listener: () => void) => () => void; read: () => number | null }>;

export type LessonFigureProps = Readonly<{
  /** The run to compare with comes first. */
  runs: readonly FigureRun[];
  width: number;
  /** Height the drawing may take; plots become lower before the text would have to shrink. */
  room?: number;
  large?: boolean;
  /** Draws the axes and positions only, for the stages before the prediction is committed. */
  empty?: boolean;
  playhead?: PlayheadSource;
  /** Index of the run being played. */
  playedRun?: number;
}>;

const drawings: { [Kind in FigureKind]: (runs: readonly FigureRun<SpecOf<Kind>>[], measures: Measures, empty: boolean) => Drawing } = {
  circle: drawCircle,
  curve: drawCurve,
  dots: drawDots,
  lanes: drawLanes,
  lattice: drawLattice,
  ruler: drawRuler,
  stems: drawStems,
  strip: drawStrip,
};

function draw<Kind extends FigureKind>(kind: Kind, runs: readonly FigureRun[], measures: Measures, empty: boolean): Drawing {
  return drawings[kind](runs.filter((run): run is FigureRun<SpecOf<Kind>> => run.figure.kind === kind), measures, empty);
}

const lowerPlots = [0.85, 0.7, 0.55, 0.45, 0.35];

export function figureDescription(runs: readonly FigureRun[]): string {
  return runs.map((run) => `${run.label}${run.recorded ? "" : ", preview"}: ${run.figure.description}`).join(" ");
}

export function LessonFigure({ runs, width, room = Infinity, large = false, empty = false, playhead, playedRun = runs.length - 1 }: LessonFigureProps): ReactElement | null {
  const current = runs.at(-1);
  if (!current) return null;
  let measures = measuresFor(width, large);
  let drawing = draw(current.figure.kind, runs, measures, empty);
  for (const tall of lowerPlots) {
    if (drawing.height <= room) break;
    measures = measuresFor(width, large, tall);
    drawing = draw(current.figure.kind, runs, measures, empty);
  }
  const height = Math.ceil(drawing.height);
  const area = drawing.areas.at(playedRun);
  const played = runs.at(playedRun);
  return (
    <svg
      aria-label={empty ? "The empty drawing of this lesson. It is filled in when the experiment begins." : figureDescription(runs)}
      className="mm-figure"
      preserveAspectRatio="xMinYMin meet"
      role="img"
      viewBox={`0 0 ${measures.width} ${height}`}
    >
      {drawing.content}
      {!empty && playhead && area && played?.figure.timing && <Playhead area={area} measures={measures} playhead={playhead} timing={played.figure.timing} />}
    </svg>
  );
}

function Playhead({ area, measures, playhead, timing }: Readonly<{ area: PanelArea; measures: Measures; playhead: PlayheadSource; timing: NonNullable<FigureSpec["timing"]> }>): ReactElement | null {
  const seconds = useSyncExternalStore(playhead.subscribe, playhead.read, playhead.read);
  if (seconds === null) return null;
  const raw = seconds / timing.secondsPerUnit;
  const at = timing.loop ? raw % timing.loop : raw;
  if ("cx" in area) {
    const angle = at * 2 * Math.PI;
    const reach = area.radius + 6 * measures.scale;
    return <line className="mm-figure__playhead" x1={round(area.cx)} y1={round(area.cy)} x2={round(area.cx + reach * Math.sin(angle))} y2={round(area.cy - reach * Math.cos(angle))} strokeWidth={round(2 * measures.scale)} />;
  }
  const x = round(area.x(at));
  return <line className="mm-figure__playhead" x1={x} y1={round(area.top)} x2={x} y2={round(area.bottom)} strokeWidth={round(2 * measures.scale)} />;
}
