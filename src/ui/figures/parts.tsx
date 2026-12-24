/** Small SVG pieces shared by the drawings. Colour and weight come from classes in figures.css. */
import type { ReactElement, ReactNode } from "react";
import type { FigureAxis } from "../../curriculum/presentation";
import { linesOf, round, spacedTicks, textWidth, tickLabel, type Extent, type FigureRun, type Measures } from "./geometry";

export type Tone = "ink" | "accent" | "edge" | "hair";

export function Line({ x1, y1, x2, y2, tone = "ink", width = 1, dash }: Readonly<{ x1: number; y1: number; x2: number; y2: number; tone?: Tone; width?: number; dash?: string }>): ReactElement {
  return <line className={`mm-stroke-${tone}`} x1={round(x1)} y1={round(y1)} x2={round(x2)} y2={round(y2)} strokeWidth={round(width)} strokeDasharray={dash} />;
}

export function Path({ points, tone = "ink", width = 2, dash, closed = false }: Readonly<{ points: readonly (readonly [number, number])[]; tone?: Tone; width?: number; dash?: string; closed?: boolean }>): ReactElement {
  const d = points.map(([x, y], index) => `${index === 0 ? "M" : "L"}${round(x)} ${round(y)}`).join("") + (closed ? "Z" : "");
  return <path className={`mm-stroke-${tone}`} d={d} fill="none" strokeWidth={round(width)} strokeDasharray={dash} strokeLinejoin="round" />;
}

export function Dot({ x, y, r, tone = "ink", open = false, width = 2 }: Readonly<{ x: number; y: number; r: number; tone?: Tone; open?: boolean; width?: number }>): ReactElement {
  return <circle className={open ? `mm-stroke-${tone} mm-fill-paper` : `mm-fill-${tone}`} cx={round(x)} cy={round(y)} r={round(r)} strokeWidth={open ? round(width) : undefined} />;
}

/** `halo` keeps a label readable where a line of the drawing passes behind it. */
export function Label({ x, y, size, tone = "ink", weight = "medium", anchor = "start", halo = false, children }: Readonly<{ x: number; y: number; size: number; tone?: "ink" | "accent" | "muted" | "paper"; weight?: "medium" | "bold"; anchor?: "start" | "middle" | "end"; halo?: boolean; children: ReactNode }>): ReactElement {
  return <text className={`mm-text-${tone} mm-text-${weight}${halo ? " mm-text-halo" : ""}`} x={round(x)} y={round(y)} fontSize={size} textAnchor={anchor}>{children}</text>;
}

export function Diamond({ x, y, r, tone = "ink", open = false, width = 2 }: Readonly<{ x: number; y: number; r: number; tone?: Tone; open?: boolean; width?: number }>): ReactElement {
  return <path className={open ? `mm-stroke-${tone} mm-fill-paper` : `mm-fill-${tone}`} d={`M${round(x)} ${round(y - r)}L${round(x + r)} ${round(y)}L${round(x)} ${round(y + r)}L${round(x - r)} ${round(y)}Z`} strokeWidth={open ? round(width) : undefined} />;
}

/** Dash pattern of anything that belongs to a run not recorded yet. */
export function dashOf(run: FigureRun<unknown>, { scale }: Measures): string | undefined {
  return run.recorded ? undefined : `${round(7 * scale)} ${round(4 * scale)}`;
}

const labelSize = (text: number): number => text * 1.15;

/** Lines of a setting that does not fit beside the name of its run; empty when it does. */
function captionLines({ caption, label }: FigureRun<unknown>, { text }: Measures, width: number, stacked: boolean): readonly string[] {
  return caption !== "" && (stacked || textWidth(`${label} ${caption}`, labelSize(text)) > width) ? linesOf(caption, width, text) : [];
}

export function headerHeight(run: FigureRun<unknown>, measures: Measures, width = measures.width, stacked = false): number {
  const lines = captionLines(run, measures, width, stacked).length;
  return measures.text * (2.1 + (lines > 0 ? 1.25 * lines - 0.25 : 0));
}

/** Whether every setting fits beside the name of its run, so that panels side by side look alike. */
export const captionsFit = (runs: readonly FigureRun<unknown>[], measures: Measures, width: number): boolean => runs.every((run) => captionLines(run, measures, width, false).length === 0);

/** Name, setting and status of one run above its panel. `stacked` puts the setting below the name even where it would fit beside it. */
export function RunHeader({ run, changed, measures, x = 0, y = 0, width = measures.width, stacked = false }: Readonly<{ run: FigureRun<unknown>; changed: boolean; measures: Measures; x?: number; y?: number; width?: number; stacked?: boolean }>): ReactElement {
  const { text } = measures;
  const size = labelSize(text);
  const lines = captionLines(run, measures, width, stacked);
  const free = width - textWidth(lines.length > 0 ? run.label : `${run.label} ${run.caption}`, size) - text;
  const status = [run.recorded ? "recorded" : "preview, not recorded", run.recorded ? "" : "preview", ""].find((candidate) => candidate.length * text * 0.52 <= free);
  return (
    <>
      <text className="mm-text-ink mm-text-bold mm-text-halo" x={x} y={round(y + size)} fontSize={round(size)}>
        {run.label}
        {lines.length === 0 ? <tspan className={changed ? "mm-text-accent" : undefined} dx={round(size * 0.5)}>{run.caption}</tspan> : null}
      </text>
      {lines.map((line, index) => <Label key={line} x={x} y={y + text * (2.55 + index * 1.25)} size={text} weight="bold" tone={changed ? "accent" : "ink"} halo>{line}</Label>)}
      {status && <Label x={x + width} y={y + size} size={text} tone="muted" anchor="end" halo>{status}</Label>}
    </>
  );
}

/** Horizontal axis with ticks, labels and the unit after the last number. */
export function AxisRow({ axis, position, y, measures, title = axis.label, nameOf = tickLabel }: Readonly<{ axis: FigureAxis; position: (value: number) => number; y: number; measures: Measures; title?: string; nameOf?: (tick: number) => string }>): ReactElement {
  const { text, scale } = measures;
  const all = axis.ticks ?? [axis.min, axis.max];
  const left = position(axis.min);
  const right = position(axis.max);
  const labelOf = (tick: number): string => `${nameOf(tick)}${tick === all[all.length - 1] && axis.unit ? ` ${axis.unit}` : ""}`;
  const placed = (tick: number): Readonly<{ anchor: "start" | "middle" | "end"; extent: Extent }> => {
    const at = position(tick);
    const labelWidth = textWidth(labelOf(tick), text);
    if (at - left < text) return { anchor: "start", extent: [left, left + labelWidth] };
    return at + labelWidth / 2 > right + 4 ? { anchor: "end", extent: [right - labelWidth, right] } : { anchor: "middle", extent: [at - labelWidth / 2, at + labelWidth / 2] };
  };
  const ticks = spacedTicks(all, (tick) => placed(tick).extent, text * 0.6);
  return (
    <>
      <Line x1={left} y1={y} x2={right} y2={y} />
      {ticks.map((tick) => {
        const x = position(tick);
        const { anchor } = placed(tick);
        return (
          <g key={tick}>
            <Line x1={x} y1={y} x2={x} y2={y + 6 * scale} />
            <Label x={anchor === "start" ? left : anchor === "end" ? right : x} y={y + 6 * scale + text * 1.05} size={text} anchor={anchor}>
              {labelOf(tick)}
            </Label>
          </g>
        );
      })}
      {title && <Label x={left} y={y + 6 * scale + text * 2.35} size={text} tone="muted">{title}</Label>}
    </>
  );
}

export const axisHeight = ({ text, scale }: Measures): number => 6 * scale + text * 2.7;
