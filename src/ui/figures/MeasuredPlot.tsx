/** Draws what was measured in one recording: the waveform as a band, other series as lines. */
import type { ReactElement } from "react";
import type { TraceAxes, TracePoint } from "../../curriculum/contracts";
import { linearScale, measuresFor, round, roundTicks, tickLabel } from "./geometry";
import { AxisRow, axisHeight, Label, Line, Path } from "./parts";

export type MeasuredPlotProps = Readonly<{ label: string; axes: TraceAxes; trace: readonly TracePoint[]; width: number; large?: boolean }>;

const lowEdge = "Waveform minimum";
const highEdge = "Waveform maximum";

export function MeasuredPlot({ label, axes, trace, width, large = false }: MeasuredPlotProps): ReactElement {
  const measures = measuresFor(width, large);
  const { text, scale } = measures;
  const points = trace.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
  if (points.length === 0) return <p className="mm-small">The measured curve of this recording was not kept.</p>;
  const names = [...new Set(points.map((point) => point.series))];
  const lines = names.filter((name) => name !== lowEdge && name !== highEdge);
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const xAxis = { ...axes.x, min: Math.min(...xs), max: Math.max(...xs) };
  const yAxis = { ...axes.y, min: Math.min(0, ...ys), max: Math.max(...ys, Math.min(0, ...ys) + 1e-9) };
  const yTicks = roundTicks(yAxis.min, yAxis.max).filter((_, index, all) => all.length <= 5 || index % 2 === 0);
  const left = text * 3;
  const top = text * (1.4 + lines.length * 1.3);
  const bottom = top + (measures.narrow ? 170 : large ? 420 : 260);
  const x = linearScale(xAxis, left, measures.width - text * 0.5);
  const y = linearScale(yAxis, bottom, top);
  const seriesPoints = (name: string): readonly (readonly [number, number])[] => points.filter((point) => point.series === name).map((point) => [x(point.x), y(point.y)] as const);
  const band = [...seriesPoints(highEdge), ...[...seriesPoints(lowEdge)].reverse()];
  const description = `${label}: ${names.length > lines.length ? ["waveform", ...lines].join(", ") : lines.join(", ")} over ${axes.x.label.toLowerCase()}, from ${tickLabel(xAxis.min)} to ${tickLabel(xAxis.max)}${axes.x.unit ? ` ${axes.x.unit}` : ""}.`;
  return (
    <svg aria-label={description} className="mm-figure" preserveAspectRatio="xMinYMin meet" role="img" viewBox={`0 0 ${measures.width} ${Math.ceil(bottom + axisHeight(measures))}`}>
      {lines.map((name, index) => (
        <g key={name}>
          <Line dash={index === 0 ? undefined : `${6 * scale} ${4 * scale}`} width={3 * scale} x1={left} x2={left + text * 2} y1={text * (0.7 + index * 1.3)} y2={text * (0.7 + index * 1.3)} />
          <Label size={text} x={left + text * 2.6} y={text * (1.05 + index * 1.3)}>{name}</Label>
        </g>
      ))}
      {yTicks.map((tick) => (
        <g key={tick}>
          <Line tone="hair" x1={left} x2={measures.width - text * 0.5} y1={y(tick)} y2={y(tick)} />
          <Label anchor="end" size={text} x={left - text * 0.6} y={y(tick) + text * 0.35}>{tickLabel(tick)}</Label>
        </g>
      ))}
      {band.length > 0 ? <path className="mm-fill-hair" d={`${band.map(([px, py], index) => `${index === 0 ? "M" : "L"}${round(px)} ${round(py)}`).join("")}Z`} /> : null}
      {lines.map((name, index) => <Path dash={index === 0 ? undefined : `${6 * scale} ${4 * scale}`} key={name} points={seriesPoints(name)} width={2.5 * scale} />)}
      <AxisRow axis={xAxis} measures={measures} position={x} y={bottom} />
    </svg>
  );
}
