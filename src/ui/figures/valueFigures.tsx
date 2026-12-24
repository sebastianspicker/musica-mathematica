/** Drawings of quantities on a line: spectra, rulers and spreads of values. */
import type { ReactElement } from "react";
import { differs, linearScale, round, same, sharedAxis, textWidth, tickLabel, type FigureRun, type Measures, type SpecOf } from "./geometry";
import { axisHeight, AxisRow, dashOf, Diamond, Dot, headerHeight, Label, Line, RunHeader } from "./parts";
import type { Drawing, PanelArea } from "./types";

type Stems = SpecOf<"stems">;

export function drawStems(runs: readonly FigureRun<Stems>[], measures: Measures, empty: boolean): Drawing {
  const { width, text, scale, tall } = measures;
  const xAxis = sharedAxis(runs.map((run) => run.figure.x));
  const yAxis = sharedAxis(runs.map((run) => run.figure.y));
  const left = text * 2.6;
  // Half a step of room, so stems at the ends of the axis are not cut.
  const reach = Math.max(0, ...runs.map((run) => run.figure.zoom?.reach ?? 0));
  const zoomWidth = empty || reach === 0 ? 0 : width * 0.4;
  const right = width - (zoomWidth ? zoomWidth + text * 1.5 : 0);
  const x = linearScale(xAxis, left + 8 * scale, right - 8 * scale);
  const plot = (runs.length > 1 ? 104 : 170) * scale * tall;
  const areas: PanelArea[] = [];
  const parts: ReactElement[] = [];
  let y = 0;
  runs.forEach((run, index) => {
    const baseline = index > 0 ? runs[0].figure : undefined;
    const top = y + (empty ? text * 1.4 : headerHeight(run, measures) + text * (run.figure.markers?.length ? 0.7 + run.figure.markers.length * 0.95 : 0.8));
    const floor = top + plot;
    const height = linearScale(yAxis, floor, top);
    const dash = dashOf(run, measures);
    if (!empty) parts.push(<RunHeader key={`head-${index}`} run={run} changed={run.caption !== runs[0].caption} measures={measures} y={y} />);
    const many = run.figure.series.length > 1;
    parts.push(
      <g key={`stems-${index}`}>
        <Label x={left - text * 0.5} y={top + text * 0.36} size={text} anchor="end">{tickLabel(yAxis.max)}</Label>
        <Label x={left - text * 0.5} y={floor + text * 0.2} size={text} anchor="end">{tickLabel(yAxis.min)}</Label>
        <Line x1={left} y1={top} x2={left} y2={floor} tone="hair" />
        <Line x1={left} y1={floor} x2={right} y2={floor} width={1.5 * scale} dash={dash} />
        {empty && <Label x={left} y={text} size={text} tone="muted">{yAxis.label}{yAxis.unit ? ` (${yAxis.unit})` : ""}</Label>}
        {/* One line of text per marker, so neighbouring labels cannot meet; all labels lie above all lines. */}
        {!empty && run.figure.markers?.map((marker, row) => <Line key={marker.label} x1={x(marker.at)} y1={top - text * (1.05 + row * 0.95)} x2={x(marker.at)} y2={floor} dash="2 3" />)}
        {!empty && run.figure.markers?.map((marker, row) => {
          const at = x(marker.at);
          const end = at > right - text * (1 + marker.label.length * 0.55);
          return <Label key={marker.label} x={at + (end ? -text * 0.4 : text * 0.4)} y={top - text * (0.35 + row * 0.95)} size={text} anchor={end ? "end" : "start"} halo>{marker.label}</Label>;
        })}
        {!empty && run.figure.series.map((series, seriesIndex) => {
          const others = baseline?.series[seriesIndex]?.stems;
          // With an enlarged view beside it, the whole axis needs only the tallest stem.
          const stems = zoomWidth ? [series.stems.reduce((tallest, stem) => (stem.y > tallest.y ? stem : tallest))] : series.stems;
          return stems.map((stem) => {
            const fresh = baseline !== undefined && !others?.some((other) => same(other.x, stem.x) && same(other.y, stem.y));
            const tone = fresh ? "accent" : "ink";
            const at = x(stem.x);
            const head = height(stem.y);
            return (
              <g key={`${series.label}-${stem.x}`}>
                <Line x1={at} y1={floor} x2={at} y2={head} tone={tone} width={3 * scale} dash={dash} />
                {many && seriesIndex > 0
                  ? <Diamond x={at} y={head} r={6.5 * scale} tone={tone} open={!run.recorded} width={2 * scale} />
                  : <Dot x={at} y={head} r={4.5 * scale} tone={tone} open={!run.recorded} width={2 * scale} />}
              </g>
            );
          });
        })}
        {zoomWidth > 0 && run.figure.zoom && enlargedStems(run.figure.zoom, run.figure.series[0].stems, reach, { left: width - zoomWidth, right: width, floor, height }, differs([run.figure.zoom, run.figure.series[0].stems], baseline && [baseline.zoom, baseline.series[0].stems]) ? "accent" : "ink", run, measures)}
      </g>,
    );
    areas.push({ top, bottom: floor, x });
    y = floor + (zoomWidth ? text * 2.2 : text * 0.5);
  });
  // Pitch classes and other counted positions carry their name in the stem; it replaces the bare number.
  const named = new Map(xAxis.unit === null ? runs[0].figure.series[0].stems.flatMap((stem) => (stem.label ? [[stem.x, stem.label] as const] : [])) : []);
  const names = runs[0].figure.series.length > 1 && !empty ? runs[0].figure.series.map((series) => series.label) : [];
  const bottom = y - (zoomWidth ? text * 2.2 : text * 0.5);
  const titles = [`${xAxis.label}. `, `Height: ${yAxis.label.toLowerCase()}`];
  const onOneLine = titles.join("").length * text * 0.52 <= width - left;
  const under = bottom + axisHeight(measures) + (onOneLine ? 0 : text * 1.25);
  return {
    height: under + (names.length ? text * 1.6 : 0),
    areas,
    content: (
      <>
        {parts}
        <AxisRow axis={xAxis} position={x} y={bottom} measures={measures} title={onOneLine ? titles.join("") : titles[0]} nameOf={named.size > 0 ? (tick) => named.get(tick) ?? String(tick) : undefined} />
        {!onOneLine && <Label x={left + 8 * scale} y={bottom + axisHeight(measures) + text * 0.9} size={text} tone="muted">{titles[1]}</Label>}
        {names.map((name, index) => (
          <g key={name}>
            {index > 0
              ? <Diamond x={left + 5 + index * text * 9} y={under + text * 0.5} r={6.5 * scale} />
              : <Dot x={left + 5} y={under + text * 0.5} r={4.5 * scale} />}
            <Label x={left + text + 5 + index * text * 9} y={under + text * 0.86} size={text}>{name}</Label>
          </g>
        ))}
      </>
    ),
  };
}

function enlargedStems(zoom: NonNullable<Stems["zoom"]>, stems: Stems["series"][number]["stems"], reach: number, box: Readonly<{ left: number; right: number; floor: number; height: (value: number) => number }>, tone: "ink" | "accent", run: FigureRun<Stems>, measures: Measures): ReactElement {
  const { text, scale } = measures;
  const at = linearScale({ label: "", unit: null, min: zoom.center - reach, max: zoom.center + reach }, box.left + 6 * scale, box.right - 6 * scale);
  return (
    <>
      <Line x1={box.left} y1={box.floor} x2={box.right} y2={box.floor} width={1.5 * scale} dash={dashOf(run, measures)} />
      {stems.map((stem) => (
        <g key={stem.x}>
          <Line x1={at(stem.x)} y1={box.floor} x2={at(stem.x)} y2={box.height(stem.y)} tone={tone} width={3 * scale} dash={dashOf(run, measures)} />
          <Dot x={at(stem.x)} y={box.height(stem.y)} r={4.5 * scale} tone={tone} open={!run.recorded} width={2 * scale} />
        </g>
      ))}
      <Label x={box.right} y={box.floor + text * 1.4} size={text} tone="muted" anchor="end">{zoom.label}</Label>
    </>
  );
}

type Ruler = SpecOf<"ruler">;

export function drawRuler(runs: readonly FigureRun<Ruler>[], measures: Measures, empty: boolean): Drawing {
  const { width, text, scale } = measures;
  // Where height is short, the enlarged view stands beside the whole ruler instead of below it.
  const beside = measures.tall < 1 && !empty;
  const full = beside ? (width - text * 2) / 2 : width;
  // One enlargement for all runs, so the same error has the same length.
  const zoom = Math.max(0, ...runs.map((run) => run.figure.zoom ?? 0));
  const axis = sharedAxis(runs.map((run) => run.figure.axis));
  const x = linearScale(axis, 6 * scale, full - 6 * scale);
  const parts: ReactElement[] = [];
  const areas: PanelArea[] = [];
  let y = 0;

  const ruler = (run: FigureRun<Ruler>, baseline: Ruler | undefined, position: (value: number) => number, floor: number, inside: (value: number) => boolean, key: string): ReactElement => {
    const { grid, target, nearest } = run.figure;
    const dash = dashOf(run, measures);
    const gridChanged = baseline !== undefined && (grid.positions.length !== baseline.grid.positions.length || grid.positions.some((value, index) => !same(value, baseline.grid.positions[index])));
    const targetTone = baseline !== undefined && !same(target.at, baseline.target.at) ? "accent" : "ink";
    const nearestTone = baseline !== undefined && nearest && !(baseline.nearest && same(nearest.at, baseline.nearest.at)) ? "accent" : "ink";
    const label = (at: number, content: string, row: number, tone: "ink" | "accent"): ReactElement => {
      const px = position(at);
      const half = content.length * text * 0.29;
      const anchor = px < half ? "start" : px > full - half ? "end" : "middle";
      return <Label x={anchor === "start" ? 0 : anchor === "end" ? full : px} y={row} size={text} weight="bold" tone={tone} anchor={anchor}>{content}</Label>;
    };
    return (
      <g key={key}>
        <Line x1={position(axis.min)} y1={floor} x2={position(axis.max)} y2={floor} width={3 * scale} dash={dash} />
        {grid.positions.filter(inside).map((value) => <Line key={value} x1={position(value)} y1={floor} x2={position(value)} y2={floor - 22 * scale} tone={gridChanged ? "accent" : "ink"} width={1.5 * scale} />)}
        {!empty && inside(target.at) && (
          <>
            <Line x1={position(target.at)} y1={floor + 6 * scale} x2={position(target.at)} y2={floor - 44 * scale} tone={targetTone} width={4 * scale} />
            {label(target.at, target.label, floor - 44 * scale - text * 0.45, targetTone)}
          </>
        )}
        {!empty && nearest && inside(nearest.at) && (
          <>
            <path
              className={`mm-stroke-${nearestTone} ${run.recorded ? `mm-fill-${nearestTone}` : "mm-fill-paper"}`}
              d={`M${round(position(nearest.at))} ${round(floor + 4 * scale)}l${7 * scale} ${12 * scale}h${-14 * scale}Z`}
              strokeWidth={round(2 * scale)}
            />
            {label(nearest.at, nearest.label, floor + 18 * scale + text, nearestTone)}
          </>
        )}
      </g>
    );
  };

  runs.forEach((run, index) => {
    const baseline = index > 0 ? runs[0].figure : undefined;
    if (!empty) parts.push(<RunHeader key={`head-${index}`} run={run} changed={run.caption !== runs[0].caption} measures={measures} y={y} />);
    const zoomLeft = beside ? full + text * 2 : 0;
    const floor = y + (empty ? 0 : headerHeight(run, measures) + text * 1.2) + 46 * scale;
    parts.push(ruler(run, baseline, x, floor, () => true, `full-${index}`));
    areas.push({ top: floor - 44 * scale, bottom: floor, x });
    y = floor + (empty || !run.figure.nearest ? 8 * scale : 20 * scale + text * 1.4);
    const { target, nearest } = run.figure;
    if (!empty && run.figure.zoom && nearest && !same(target.at, nearest.at)) {
      const near = linearScale({ label: "", unit: null, min: target.at - zoom, max: target.at + zoom }, zoomLeft + 6 * scale, width - 6 * scale);
      const lower = beside ? floor : y + text * 1.6 + 30 * scale;
      const error = nearest.at - target.at;
      const enlarged = [`Enlarged: ${tickLabel(zoom)} ${axis.unit ?? ""} to each side of ${target.label}`, `Enlarged: ±${tickLabel(zoom)} ${axis.unit ?? ""}`].find((title) => textWidth(title, text) <= width - zoomLeft) ?? "Enlarged";
      const between = [near(target.at), near(nearest.at)];
      const tone = baseline && !(baseline.nearest && same(error, baseline.nearest.at - baseline.target.at)) ? "accent" : "ink";
      parts.push(
        <g key={`zoom-${index}`}>
          <Label x={zoomLeft} y={lower - 30 * scale - text * 0.6} size={text} tone="muted">{enlarged}</Label>
          <Line x1={zoomLeft + 6 * scale} y1={lower} x2={width - 6 * scale} y2={lower} width={2 * scale} dash={dashOf(run, measures)} />
          {run.figure.grid.positions.filter((value) => Math.abs(value - target.at) <= zoom).map((value) => <Line key={value} x1={near(value)} y1={lower} x2={near(value)} y2={lower - 18 * scale} width={2 * scale} tone={tone} />)}
          <Line x1={near(target.at)} y1={lower + 4 * scale} x2={near(target.at)} y2={lower - 26 * scale} width={4 * scale} />
          <Line x1={between[0]} y1={lower + 10 * scale} x2={between[1]} y2={lower + 10 * scale} width={5 * scale} tone={tone} />
          <Label x={Math.max(...between) + text * 0.6} y={lower + 10 * scale + text * 0.8} size={text} weight="bold" tone={tone}>{`${error > 0 ? "+" : "−"}${Math.abs(error).toFixed(2)} ${axis.unit ?? ""}`}</Label>
        </g>,
      );
      if (!beside) y = lower + 12 * scale + text * 1.4;
    }
    y += text * 0.6;
  });
  const { label } = runs[0].figure.grid;
  const title = runs.every((run) => run.figure.grid.label === label) ? `${axis.label}. Marks: ${label}` : axis.label;
  return { height: y + axisHeight(measures), areas, content: <>{parts}<AxisRow axis={axis} position={x} y={y} measures={measures} title={title} /></> };
}

type Dots = SpecOf<"dots">;

export function drawDots(runs: readonly FigureRun<Dots>[], measures: Measures, empty: boolean): Drawing {
  const { width, text, scale, tall } = measures;
  const axis = sharedAxis(runs.map((run) => run.figure.axis));
  const x = linearScale(axis, 8 * scale, width - 8 * scale);
  const radius = 5 * scale;
  const parts: ReactElement[] = [];
  const areas: PanelArea[] = [];
  let y = 0;
  runs.forEach((run, index) => {
    const baseline = index > 0 ? runs[0].figure : undefined;
    const { values, center, interval, reference } = run.figure;
    // Values that would overlap are stacked upwards.
    const columns = new Map<number, number>();
    const placed = [...values].sort((left, right) => left - right).map((value) => {
      const column = Math.round(x(value) / (radius * 2));
      const level = columns.get(column) ?? 0;
      columns.set(column, level + 1);
      return { value, level };
    });
    const tallest = Math.max(1, ...columns.values());
    const step = Math.min(radius * 2 + 1, (90 * scale * tall) / tallest);
    const top = y + (empty ? 0 : headerHeight(run, measures) + (reference ? text * 1.5 : text * 0.4));
    const floor = top + Math.max(46 * scale * tall, tallest * step + radius * 2);
    const dash = dashOf(run, measures);
    const labelRoom = textWidth(interval.label, text) + text;
    const side = x(interval.to) + labelRoom < width ? "right" : x(interval.from) > labelRoom ? "left" : "below";
    const below = !empty && side === "below" ? text * 1.25 : 0;
    const fresh = (value: number): boolean => baseline !== undefined && !baseline.values.some((other) => same(other, value));
    const tone = baseline !== undefined && (!same(center.at, baseline.center.at) || !same(interval.from, baseline.interval.from) || !same(interval.to, baseline.interval.to)) ? "accent" : "ink";
    if (!empty) parts.push(<RunHeader key={`head-${index}`} run={run} changed={run.caption !== runs[0].caption} measures={measures} y={y} />);
    parts.push(
      <g key={`dots-${index}`}>
        {!empty && <Line x1={x(axis.min)} y1={floor} x2={x(axis.max)} y2={floor} tone="edge" dash={dash} />}
        {!empty && (
          <>
            {reference && (
              <>
                <Line x1={x(reference.at)} y1={top - text * 0.3} x2={x(reference.at)} y2={floor + 26 * scale} dash="4 4" width={1.5 * scale} />
                <Label x={x(reference.at)} y={top - text * 0.6} size={text} anchor={x(reference.at) > width * 0.75 ? "end" : x(reference.at) < width * 0.25 ? "start" : "middle"}>{reference.label}</Label>
              </>
            )}
            {placed.map(({ value, level }, at) => <Dot key={at} x={x(value)} y={floor - radius - 2 - level * step} r={radius} tone={fresh(value) ? "accent" : "ink"} open={!run.recorded} width={2 * scale} />)}
            <Line x1={x(interval.from)} y1={floor + 16 * scale} x2={x(interval.to)} y2={floor + 16 * scale} tone={tone} width={6 * scale} />
            {[interval.from, interval.to].map((end) => <Line key={end} x1={x(end)} y1={floor + 8 * scale} x2={x(end)} y2={floor + 24 * scale} tone={tone} width={2 * scale} />)}
            <Line x1={x(center.at)} y1={floor + 4 * scale} x2={x(center.at)} y2={floor + 28 * scale} tone={tone} width={4 * scale} />
            <Label x={x(center.at)} y={floor + 30 * scale + text * 0.9} size={text} weight="bold" tone={tone} anchor={x(center.at) < text * 3 ? "start" : x(center.at) > width - text * 3 ? "end" : "middle"}>{center.label}</Label>
            {side === "below"
              ? <Label x={x(center.at)} y={floor + 30 * scale + text * 2.15} size={text} tone={tone} anchor="middle">{interval.label}</Label>
              : <Label x={side === "right" ? x(interval.to) + text * 0.7 : x(interval.from) - text * 0.7} y={floor + 16 * scale + text * 0.36} size={text} tone={tone} anchor={side === "right" ? "start" : "end"}>{interval.label}</Label>}
          </>
        )}
      </g>,
    );
    areas.push({ top, bottom: floor, x });
    y = floor + below + (empty ? 6 * scale : 30 * scale + text * 1.9);
  });
  return { height: y + axisHeight(measures), areas, content: <>{parts}<AxisRow axis={axis} position={x} y={y} measures={measures} /></> };
}
