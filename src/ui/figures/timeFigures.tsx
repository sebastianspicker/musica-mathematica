/** Drawings whose main axis is time or order: lanes, strips and curves. */
import type { ReactElement } from "react";
import type { FigurePoint } from "../../curriculum/presentation";
import { differs, linearScale, linesOf, round, same, sharedAxis, type FigureRun, type Measures, type SpecOf } from "./geometry";
import { axisHeight, AxisRow, dashOf, Dot, headerHeight, Label, Line, Path, RunHeader } from "./parts";
import type { Drawing, PanelArea } from "./types";

type Lanes = SpecOf<"lanes">;
type LaneEvent = Lanes["lanes"][number]["events"][number];

const isKnownEvent = (event: LaneEvent, others: readonly LaneEvent[] | undefined): boolean => (
  others?.some((other) => same(other.at, event.at) && same(other.weight, event.weight) && Boolean(other.muted) === Boolean(event.muted)) ?? false
);

export function drawLanes(runs: readonly FigureRun<Lanes>[], measures: Measures, empty: boolean): Drawing {
  const { width, text, scale, tall } = measures;
  const axis = sharedAxis(runs.map((run) => run.figure.time));
  const several = runs.some((run) => run.figure.lanes.length > 1);
  const left = several ? text * 4 : 5 * scale;
  const position = linearScale(axis, left, width - 5 * scale);
  const laneHeight = (several ? 46 : empty ? 140 : 76) * scale * tall;
  const spansOf = (run: FigureRun<Lanes>) => (empty ? [] : run.figure.spans ?? []);
  const areas: PanelArea[] = [];
  const parts: ReactElement[] = [];
  let y = 0;
  runs.forEach((run, index) => {
    const baseline = index > 0 ? runs[0] : undefined;
    const dash = dashOf(run, measures);
    const top = y;
    const body = top + (empty ? 0 : headerHeight(run, measures));
    const lanesBottom = body + run.figure.lanes.length * laneHeight;
    if (!empty) parts.push(<RunHeader key={`head-${index}`} run={run} changed={run.caption !== runs[0].caption} measures={measures} y={top} />);
    run.figure.lanes.forEach((lane, laneIndex) => {
      const floor = body + (laneIndex + 1) * laneHeight;
      const usable = laneHeight - 8 * scale;
      const others = baseline?.figure.lanes[laneIndex]?.events;
      parts.push(
        <g key={`lane-${index}-${laneIndex}`}>
          {several && <Label x={0} y={floor - usable * 0.3} size={text} weight="bold">{lane.label}</Label>}
          {!empty && <Line x1={position(axis.min)} y1={floor} x2={position(axis.max)} y2={floor} width={2 * scale} dash={dash} />}
          {!empty && lane.threshold !== undefined && <Line x1={position(axis.min)} y1={floor - usable * lane.threshold} x2={position(axis.max)} y2={floor - usable * lane.threshold} tone={baseline && baseline.figure.lanes[laneIndex]?.threshold !== lane.threshold ? "accent" : "edge"} dash="2 3" />}
          {!empty && lane.events.map((event) => {
            const fresh = baseline !== undefined && !isKnownEvent(event, others);
            const heavy = event.weight >= 0.999;
            const x = position(event.at);
            const height = Math.max(4, usable * event.weight);
            if (event.muted) return <Line key={event.at} x1={x} y1={floor} x2={x} y2={floor - height} tone={fresh ? "accent" : "edge"} width={scale} />;
            return (
              <g key={event.at}>
                <Line x1={x} y1={floor} x2={x} y2={floor - height} tone={fresh ? "accent" : "ink"} width={(heavy ? 7 : 3) * scale} dash={dash} />
                {heavy && <Dot x={x} y={floor - height} r={5 * scale} tone={fresh ? "accent" : "ink"} open={!run.recorded} width={2 * scale} />}
              </g>
            );
          })}
        </g>,
      );
    });
    areas.push({ top: body, bottom: lanesBottom, x: position });
    y = lanesBottom;
    spansOf(run).forEach((span, spanIndex) => {
      const row = y + text * (0.95 + spanIndex * 1.55);
      const changed = baseline !== undefined && !baseline.figure.spans?.some((other) => other.label === span.label);
      const tone = changed ? "accent" : "ink";
      const [from, to] = [position(span.from), Math.min(position(span.to), position(axis.max))];
      const inside = to + text * (0.6 + span.label.length * 0.58) > width;
      parts.push(
        <g key={`span-${index}-${span.label}`}>
          <Line x1={from} y1={row} x2={to} y2={row} tone={tone} width={2 * scale} />
          {[from, to].map((x) => <Line key={x} x1={x} y1={row - 5 * scale} x2={x} y2={row + 5 * scale} tone={tone} width={2 * scale} />)}
          <Label x={inside ? to : to + text * 0.6} y={inside ? row - text * 0.45 : row + text * 0.36} size={text} tone={tone} weight="bold" anchor={inside ? "end" : "start"}>{span.label}</Label>
        </g>,
      );
    });
    y += spansOf(run).length * text * 1.55 + text * 0.9;
  });
  const ticks = axis.ticks ?? [];
  const guides = (empty && axis.unit === null ? [] : ticks).map((tick) => <Line key={`guide-${tick}`} x1={position(tick)} y1={empty ? 0 : headerHeight(runs[0], measures)} x2={position(tick)} y2={y} tone="hair" />);
  return {
    height: y + axisHeight(measures),
    areas,
    content: <>{guides}{parts}<AxisRow axis={empty && axis.unit === null ? { ...axis, ticks: [axis.min, axis.max] } : axis} position={position} y={y} measures={measures} /></>,
  };
}

type Strip = SpecOf<"strip">;

/** Neighbouring cells that look the same are drawn as one bar once single cells would be too thin. */
function cellGroups(cells: readonly (0 | 1)[], isNew: (index: number) => boolean, single: boolean): readonly Readonly<{ from: number; length: number; state: 0 | 1; fresh: boolean }>[] {
  const groups: { from: number; length: number; state: 0 | 1; fresh: boolean }[] = [];
  cells.forEach((state, index) => {
    const last = groups[groups.length - 1];
    const fresh = isNew(index);
    if (!single && last && last.state === state && last.fresh === fresh) last.length += 1;
    else groups.push({ from: index, length: 1, state, fresh });
  });
  return groups;
}

export function drawStrip(runs: readonly FigureRun<Strip>[], measures: Measures, empty: boolean): Drawing {
  const { width, text, scale, tall } = measures;
  const left = text * 3.4;
  const longest = Math.max(...runs.map((run) => run.figure.cells.length));
  const axis = { label: "Event", unit: null, min: 0, max: longest };
  const position = linearScale(axis, left, width);
  const cell = position(1) - position(0);
  const row = 30 * scale * tall;
  const areas: PanelArea[] = [];
  const parts: ReactElement[] = [];
  let y = 0;
  runs.forEach((run, index) => {
    const baseline = index > 0 ? runs[0].figure.cells : undefined;
    const body = y + (empty ? 0 : headerHeight(run, measures));
    const gap = cell >= 8 ? Math.max(1, cell * 0.12) : 0;
    if (!empty) parts.push(<RunHeader key={`head-${index}`} run={run} changed={run.caption !== runs[0].caption} measures={measures} y={y} />);
    parts.push(
      <g key={`strip-${index}`}>
        {run.figure.states.map((state, value) => <Label key={state} x={0} y={body + row * (1.5 - value) + text * 0.36} size={text} weight="bold">{state}</Label>)}
        <Line x1={left} y1={body} x2={width} y2={body} dash={dashOf(run, measures)} />
        <Line x1={left} y1={body + row} x2={width} y2={body + row} tone="hair" />
        <Line x1={left} y1={body + row * 2} x2={width} y2={body + row * 2} dash={dashOf(run, measures)} />
        {!empty && cellGroups(run.figure.cells, (at) => baseline !== undefined && baseline[at] !== run.figure.cells[at], cell >= 8).map((group) => (
          <rect
            className={`mm-fill-${group.fresh ? "accent" : "ink"}`}
            key={group.from}
            x={round(position(group.from) + gap / 2)}
            y={round(body + (1 - group.state) * row + 3 * scale)}
            width={round(Math.max(1, cell * group.length - gap))}
            height={round(row - 6 * scale)}
          />
        ))}
      </g>,
    );
    areas.push({ top: body, bottom: body + row * 2, x: position });
    y = body + row * 2 + text * 0.9;
  });
  const numbers = [1, ...[0.25, 0.5, 0.75].map((share) => Math.round(longest * share)), longest];
  parts.push(
    <g key="numbers">
      <Label x={0} y={y + text * 0.6} size={text} tone="muted">event</Label>
      {numbers.map((number) => <Label key={number} x={number === longest ? width : position(number - 0.5)} y={y + text * 0.6} size={text} anchor={number === longest ? "end" : "middle"}>{number}</Label>)}
    </g>,
  );
  y += text * 1.2;
  if (!empty) {
    const companion = drawCompanion(runs, measures, y + text * 1.2);
    parts.push(<g key="companion">{companion.content}</g>);
    y = companion.bottom;
  }
  return { height: y + 4, areas, content: <>{parts}</> };
}

function drawCompanion(runs: readonly FigureRun<Strip>[], measures: Measures, top: number): Readonly<{ content: ReactElement; bottom: number }> {
  const first = runs[0].figure.companion;
  if (first.type === "share") return drawShares(runs, measures, top);
  if (first.type === "matrix") return drawMatrix(runs, measures, top);
  return drawChoiceCurve(runs, measures, top);
}

const percent = (value: number): string => `${Number((value * 100).toFixed(1))}%`;

function drawShares(runs: readonly FigureRun<Strip>[], measures: Measures, start: number): Readonly<{ content: ReactElement; bottom: number }> {
  const { width, text, scale } = measures;
  const title = linesOf(`Share of ${runs[0].figure.states[1]}. The upright marks the chosen probability.`, width, text * 0.95);
  const top = start + (title.length - 1) * text * 1.25;
  const left = text * 5;
  const right = width - text * 5;
  const position = linearScale({ label: "", unit: null, min: 0, max: 1 }, left, right);
  const height = 22 * scale;
  const rows = runs.flatMap((run, index) => {
    const { companion } = run.figure;
    if (companion.type !== "share") return [];
    const y = top + index * (height + text * 0.9) + text * 1.3;
    const changed = index > 0 && differs(companion, runs[0].figure.companion);
    return [(
      <g key={run.label}>
        <Label x={0} y={y + height * 0.5 + text * 0.36} size={text} weight="bold">{run.label}</Label>
        <Line x1={left} y1={y + height} x2={right} y2={y + height} dash={dashOf(run, measures)} />
        <rect className={`mm-fill-${changed ? "accent" : "ink"}`} x={round(left)} y={round(y + 3)} width={round(Math.max(1, position(companion.observed) - left))} height={round(height - 6)} />
        <Line x1={position(companion.expected)} y1={y - 4 * scale} x2={position(companion.expected)} y2={y + height + 4 * scale} tone={position(companion.observed) > position(companion.expected) + 2 ? "hair" : "ink"} width={3 * scale} />
        <Label x={width} y={y + height * 0.5 + text * 0.36} size={text} weight="bold" anchor="end" tone={changed ? "accent" : "ink"}>{percent(companion.observed)}</Label>
      </g>
    )];
  });
  const bottom = top + runs.length * (height + text * 0.9) + text * 1.3;
  return { content: <>{title.map((line, index) => <Label key={line} x={0} y={start + index * text * 1.25} size={text} tone="muted">{line}</Label>)}{rows}</>, bottom };
}

function drawMatrix(runs: readonly FigureRun<Strip>[], measures: Measures, top: number): Readonly<{ content: ReactElement; bottom: number }> {
  const { width, text, scale } = measures;
  const left = text * 5;
  const column = Math.min((width - left) / 2, text * 16);
  const row = text * 2.4;
  const names = [...runs[0].figure.states].reverse();
  const cells = names.flatMap((from, rowIndex) => names.map((to, columnIndex) => {
    const x = left + columnIndex * column;
    const y = top + row * (rowIndex + 1);
    return (
      <g key={`${from}${to}`}>
        <rect className="mm-stroke-ink" fill="none" x={round(x)} y={round(y)} width={round(column)} height={round(row)} strokeWidth="1" />
        {runs.map((run, index) => {
          const { companion } = run.figure;
          if (companion.type !== "matrix") return null;
          const value = companion.rows[rowIndex][columnIndex];
          const before = runs[0].figure.companion.type === "matrix" ? runs[0].figure.companion.rows[rowIndex][columnIndex] : value;
          return <Label key={run.label} x={x + text * 0.8 + index * text * 4.2} y={y + row * 0.5 + text * 0.5} size={text * 1.35} weight="bold" tone={same(value, before) ? "ink" : "accent"}>{Number(value.toFixed(2))}</Label>;
        })}
      </g>
    );
  }));
  return {
    content: (
      <>
        {names.map((to, index) => <Label key={`to-${to}`} x={left + index * column} y={top + row - text * 0.6} size={text} tone="muted">to {to}</Label>)}
        {names.map((from, index) => <Label key={`from-${from}`} x={0} y={top + row * (index + 1.5) + text * 0.36} size={text} tone="muted">from {from}</Label>)}
        {cells}
      </>
    ),
    bottom: top + row * 3 + 4 * scale,
  };
}

function drawChoiceCurve(runs: readonly FigureRun<Strip>[], measures: Measures, top: number): Readonly<{ content: ReactElement; bottom: number }> {
  const { text, scale, tall } = measures;
  const first = runs[0].figure.companion;
  if (first.type !== "curve") return { content: <></>, bottom: top };
  const left = text * 2.6;
  const right = Math.min(measures.width - text, left + 420 * Math.max(1, scale));
  const bottom = top + 120 * scale * tall;
  const x = linearScale(first.x, left, right);
  const y = linearScale(first.y, bottom, top + text * 0.6);
  const spots = runs.flatMap((run) => (run.figure.companion.type === "curve"
    ? [{ run, at: [x(run.figure.companion.at.x), y(run.figure.companion.at.y)] as const, tone: differs(run.figure.companion.at, first.at) ? "accent" as const : "ink" as const }]
    : []));
  return {
    content: (
      <>
        <Line x1={left} y1={bottom} x2={left} y2={top + text * 0.6} />
        <Label x={left - text * 0.5} y={y(first.y.max) + text * 0.36} size={text} anchor="end">{first.y.max}</Label>
        <Label x={left - text * 0.5} y={bottom} size={text} anchor="end">{first.y.min}</Label>
        <Path points={first.points.map((point) => [x(point.x), y(point.y)] as const)} width={3 * scale} />
        {spots.map(({ run, at, tone }) => <Dot key={run.label} x={at[0]} y={at[1]} r={7 * scale} tone={tone} open={!run.recorded} width={3 * scale} />)}
        {spots.map(({ run, at, tone }, index) => {
          const before = at[0] > right - text * 4;
          const other = spots[1 - index];
          const close = other !== undefined && Math.abs(other.at[0] - at[0]) < text * 4.5 && Math.abs(other.at[1] - at[1]) < text * 1.3;
          if (close && index > 0 && tone === "ink") return null;
          // Two runs at one point share a label; two that are merely close get one above and one below.
          const label = close && spots.every((spot) => spot.tone === "ink") ? spots.map((spot) => spot.run.label).join(", ") : run.label;
          const shift = close && label === run.label ? (index === 0 ? -0.7 : 1.3) : before ? 0.9 : 0.1;
          return <Label key={run.label} x={at[0] + text * (before ? -0.8 : 0.8)} y={at[1] + text * shift} size={text} weight="bold" anchor={before ? "end" : "start"} tone={tone} halo>{label}</Label>;
        })}
        <AxisRow axis={first.x} position={x} y={bottom} measures={measures} />
        <Label x={left + text * 0.6} y={top + text * 0.4} size={text} tone="muted">{first.y.label}{first.y.unit ? ` (${first.y.unit})` : ""}</Label>
      </>
    ),
    bottom: bottom + axisHeight(measures),
  };
}

type Curve = SpecOf<"curve">;

const samePoints = (left: readonly FigurePoint[], right: readonly FigurePoint[]): boolean => (
  left.length === right.length && left.every((point, index) => same(point.x, right[index].x) && same(point.y, right[index].y))
);

export function drawCurve(runs: readonly FigureRun<Curve>[], measures: Measures, empty: boolean): Drawing {
  const { width, text, scale, narrow, tall } = measures;
  const xAxis = sharedAxis(runs.map((run) => run.figure.x));
  const yAxis = sharedAxis(runs.map((run) => run.figure.y));
  const withPhases = !empty && runs.some((run) => run.figure.phases);
  const side = withPhases && !narrow ? 150 * scale : 0;
  const left = text * 3;
  const right = width - side - (side ? text * 1.5 : 4);
  const headerTop = (index: number): number => runs.slice(0, index).reduce((sum, run) => sum + headerHeight(run, measures), 0);
  const top = empty ? text * 1.6 : headerTop(runs.length) + text * 1.4;
  const bottom = top + (narrow ? 170 : 210 * scale) * tall;
  const x = linearScale(xAxis, left, right);
  const y = linearScale(yAxis, bottom, top);
  const parts: ReactElement[] = [];
  runs.forEach((run, index) => {
    if (empty) return;
    const baseline = index > 0 ? runs[0] : undefined;
    const row = headerTop(index);
    const line = run.figure.series.every((series, at) => baseline?.figure.series[at] && samePoints(series.points, baseline.figure.series[at].points)) ? "ink" : baseline ? "accent" : "ink";
    parts.push(
      <g key={`run-${index}`}>
        <RunHeader run={run} changed={run.caption !== runs[0].caption} measures={measures} y={row} />
        {run.figure.series.map((series, at) => <Path key={series.label} points={series.points.map((point) => [x(point.x), y(point.y)] as const)} tone={line} width={(at > 0 ? 2 : index > 0 ? 2.5 : 5) * scale} dash={dashOf(run, measures)} />)}
      </g>,
    );
  });
  const phaseRows = withPhases ? runs.map((run, index) => {
    const radius = narrow ? 48 : Math.min(58 * scale, (bottom - top) / (runs.length * 2.7));
    const cx = narrow ? radius + 10 + index * (width / 2) : width - side / 2;
    const cy = narrow ? bottom + axisHeight(measures) + text * 2.4 + radius : top + radius + 8 + index * (radius * 2 + text * 2.1);
    return (
      <g key={`phase-${run.label}`}>
        <circle className="mm-stroke-ink" cx={round(cx)} cy={round(cy)} r={round(radius)} fill="none" strokeWidth={round(1.5 * scale)} strokeDasharray={dashOf(run, measures)} />
        {run.figure.phases?.positions.map((turn, player) => <Dot key={player} x={cx + radius * Math.sin(turn * 2 * Math.PI)} y={cy - radius * Math.cos(turn * 2 * Math.PI)} r={5 * scale} tone={index > 0 && differs(run.figure.phases, runs[0].figure.phases) ? "accent" : "ink"} open={!run.recorded} width={2 * scale} />)}
        <Label x={cx} y={cy + text * 0.36} size={text} weight="bold" anchor="middle">{run.label}</Label>
      </g>
    );
  }) : [];
  const phaseLabel = runs[0].figure.phases?.label;
  const plotBottom = bottom + axisHeight(measures);
  return {
    height: plotBottom + (withPhases && narrow ? 96 + text * 3.4 : 4),
    areas: runs.map(() => ({ top, bottom, x })),
    content: (
      <>
        {(yAxis.ticks ?? []).map((tick) => (
          <g key={tick}>
            <Line x1={left} y1={y(tick)} x2={right} y2={y(tick)} tone="hair" />
            <Label x={left - text * 0.5} y={y(tick) + text * 0.36} size={text} anchor="end">{Number(tick.toFixed(2))}</Label>
          </g>
        ))}
        <Label x={left} y={top - text * 0.6} size={text} tone="muted">{yAxis.label}{yAxis.unit ? ` (${yAxis.unit})` : ""}</Label>
        {parts}
        <AxisRow axis={xAxis} position={x} y={bottom} measures={measures} />
        {phaseRows}
        {withPhases && phaseLabel && <Label x={narrow ? 0 : width - side / 2} y={narrow ? plotBottom + text : top - text * 0.6} size={text} tone="muted" anchor={narrow ? "start" : "middle"}>{phaseLabel}</Label>}
      </>
    ),
  };
}
