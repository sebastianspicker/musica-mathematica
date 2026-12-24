/** Drawings of cycles and chord networks. */
import type { ReactElement } from "react";
import { round, same, type Extent, type FigureRun, type Measures, type SpecOf } from "./geometry";
import { captionsFit, dashOf, Dot, headerHeight, Label, Line, Path, RunHeader } from "./parts";
import type { Drawing, PanelArea } from "./types";

type Circle = SpecOf<"circle">;
type Group = Circle["groups"][number];

const onCircle = (cx: number, cy: number, radius: number, turn: number): readonly [number, number] => [
  cx + radius * Math.sin(turn * 2 * Math.PI),
  cy - radius * Math.cos(turn * 2 * Math.PI),
];

function arcPath(cx: number, cy: number, radius: number, from: number, turns: number): string {
  const [x1, y1] = onCircle(cx, cy, radius, from);
  const [x2, y2] = onCircle(cx, cy, radius, from + turns);
  return `M${round(x1)} ${round(y1)}A${round(radius)} ${round(radius)} 0 ${Math.abs(turns) > 0.5 ? 1 : 0} ${turns > 0 ? 1 : 0} ${round(x2)} ${round(y2)}`;
}

export function drawCircle(runs: readonly FigureRun<Circle>[], measures: Measures, empty: boolean): Drawing {
  const { width, text, scale, narrow, tall } = measures;
  const gap = text * 1.5;
  const panel = runs.length > 1 ? (width - gap) / runs.length : width;
  const radius = Math.min(panel / 2 - text * 2.2, (narrow ? 105 : 125 * scale) * tall);
  const stacked = !captionsFit(runs, measures, panel);
  const top = empty ? 0 : Math.max(...runs.map((run) => headerHeight(run, measures, panel, stacked))) + text * 0.6;
  const cy = top + text * 1.9 + radius;
  const areas: PanelArea[] = [];
  const parts = runs.map((run, index): ReactElement => {
    const baseline = index > 0 ? runs[0].figure : undefined;
    const x0 = index * (panel + gap);
    const cx = x0 + (runs.length > 1 ? panel / 2 : Math.min(panel / 2, radius + text * 6));
    const { steps, stepLabels, groups, arc } = run.figure;
    const dash = dashOf(run, measures);
    const isFresh = (group: Group, position: number): boolean => {
      const other = baseline?.groups.find((candidate) => candidate.label === group.label);
      return baseline !== undefined && !other?.positions.some((candidate) => same(candidate, position));
    };
    areas.push({ cx, cy, radius });
    // Up to 24 labels fit around the circle; beyond that only every second or fourth one is written.
    const labelEvery = steps === null ? 1 : Math.ceil(steps / (narrow && runs.length > 1 ? 12 : 24));
    return (
      <g key={run.label}>
        {!empty && <RunHeader run={run} changed={run.caption !== runs[0].caption} measures={measures} x={x0} width={panel} stacked={stacked} />}
        <circle className="mm-stroke-ink" cx={round(cx)} cy={round(cy)} r={round(radius)} fill="none" strokeWidth={round(2 * scale)} strokeDasharray={dash} />
        {Array.from({ length: steps ?? 4 }, (_, step) => {
          const turn = step / (steps ?? 4);
          const [tx, ty] = onCircle(cx, cy, radius + text * 1.35, turn);
          const [ax, ay] = onCircle(cx, cy, radius - 5 * scale, turn);
          const [bx, by] = onCircle(cx, cy, radius + 4 * scale, turn);
          return (
            <g key={step}>
              <Line x1={ax} y1={ay} x2={bx} y2={by} width={1.5 * scale} />
              {steps !== null && step % labelEvery === 0 && <Label x={tx} y={ty + text * 0.36} size={text} anchor="middle">{stepLabels?.[step] ?? step + 1}</Label>}
            </g>
          );
        })}
        {/* The thinner hand of the first group lies over the other, so both show where they meet. */}
        {!empty && [...groups].sort((left, right) => Number(left.shape === "hand" && left.role === "source") - Number(right.shape === "hand" && right.role === "source")).map((group) => {
          const vertices = [...group.positions].sort((left, right) => left - right);
          const changed = vertices.some((position) => isFresh(group, position)) || (baseline !== undefined && baseline.groups.find((candidate) => candidate.label === group.label)?.positions.length !== vertices.length);
          const tone = changed ? "accent" : "ink";
          if (group.shape === "hand") {
            return vertices.map((position) => {
              const [hx, hy] = onCircle(cx, cy, radius, position);
              const [lx, ly] = onCircle(cx, cy, radius * (group.role === "source" ? 0.74 : 0.36), position);
              return (
                <g key={`${group.label}-${position}`}>
                  <Line x1={cx} y1={cy} x2={hx} y2={hy} tone={tone} width={(group.role === "result" ? 6 : 3) * scale} dash={dash} />
                  <Dot x={hx} y={hy} r={(group.role === "source" ? 5 : 8) * scale} tone={tone} open={!run.recorded} width={(group.role === "source" ? 2 : 3) * scale} />
                  <circle className="mm-fill-paper" cx={round(lx)} cy={round(ly)} r={round(text * 0.85)} />
                  <Label x={lx} y={ly + text * 0.4} size={text * 1.15} weight="bold" tone={tone} anchor="middle">{group.label}</Label>
                </g>
              );
            });
          }
          const source = group.role === "source";
          return (
            <g key={group.label}>
              {vertices.length > 1 && <Path points={vertices.map((position) => onCircle(cx, cy, radius, position))} tone={source ? "edge" : tone} width={(source ? 1.5 : 4) * scale} dash={source ? undefined : dash} closed={vertices.length > 2} />}
              {!source && vertices.map((position) => {
                const [vx, vy] = onCircle(cx, cy, radius, position);
                return <Dot key={position} x={vx} y={vy} r={8 * scale} tone={isFresh(group, position) ? "accent" : "ink"} open={!run.recorded} width={3 * scale} />;
              })}
            </g>
          );
        })}
        {!empty && arc && <Label x={cx} y={cy + radius + text * 2.6} size={text} weight="bold" anchor="middle" tone={baseline !== undefined && !(baseline.arc && same(baseline.arc.turns, arc.turns)) ? "accent" : "ink"}>{arc.label.replace("-", "−")}</Label>}
        {!empty && arc && !same(arc.turns, 0) && (() => {
          const changed = baseline !== undefined && !(baseline.arc && same(baseline.arc.turns, arc.turns) && same(baseline.arc.from, arc.from));
          const outer = radius + 9 * scale;
          const end = arc.from + arc.turns;
          const [ex, ey] = onCircle(cx, cy, outer, end);
          const side = Math.sign(arc.turns);
          const heading = (end * 2 * Math.PI) + (side > 0 ? 0 : Math.PI);
          const size = 11 * scale;
          const corner = (forward: number, sideways: number): string => `${round(ex + forward * Math.cos(heading) - sideways * Math.sin(heading))} ${round(ey + forward * Math.sin(heading) + sideways * Math.cos(heading))}`;
          return (
            <>
              <path className={`mm-stroke-${changed ? "accent" : "ink"}`} d={arcPath(cx, cy, outer, arc.from, arc.turns)} fill="none" strokeWidth={round(5 * scale)} />
              <path className={`mm-fill-${changed ? "accent" : "ink"}`} d={`M${corner(size * 0.4, 0)}L${corner(-size * 0.8, size * 0.7)}L${corner(-size * 0.8, -size * 0.7)}Z`} />
            </>
          );
        })()}
      </g>
    );
  });
  return { height: cy + radius + text * (runs.some((run) => run.figure.arc) ? 3.1 : 2.2), areas, content: <>{parts}</> };
}

type Lattice = SpecOf<"lattice">;

const pitchNames = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];

export function drawLattice(runs: readonly FigureRun<Lattice>[], measures: Measures, empty: boolean): Drawing {
  const { width, text, narrow } = measures;
  // One range for all runs, so the same step has the same slope.
  const pitches = runs.flatMap((run) => run.figure.moves.flatMap((move) => [pitchOf(move), pitchOf(move) + move.semitones]));
  const range: Extent = [Math.min(...pitches), Math.max(...pitches)];
  const voicesBeside = !narrow && !empty;
  const latticeWidth = voicesBeside ? width * 0.66 : width;
  const parts: ReactElement[] = [];
  const areas: PanelArea[] = [];
  let y = 0;
  runs.forEach((run, index) => {
    const baseline = index > 0 ? runs[0].figure : undefined;
    const top = y + (empty ? 0 : headerHeight(run, measures) + text * 0.3);
    if (!empty) parts.push(<RunHeader key={`head-${index}`} run={run} changed={run.caption !== runs[0].caption} measures={measures} y={y} />);
    const lattice = chordStrip(run, baseline, measures, latticeWidth, top, empty);
    parts.push(<g key={`lattice-${index}`}>{lattice.content}</g>);
    let bottom = lattice.bottom;
    if (!empty) {
      const voicesTop = voicesBeside ? top : bottom + text * 0.6;
      const voices = voiceMoves(run, baseline, range, measures, voicesBeside ? latticeWidth + text * 2 : 0, voicesBeside ? width - latticeWidth - text * 2 : width, voicesTop, voicesBeside ? bottom - top : text * 7);
      parts.push(<g key={`voices-${index}`}>{voices}</g>);
      if (!voicesBeside) bottom = voicesTop + text * 7;
    }
    areas.push({ top, bottom, x: () => 0 });
    y = bottom + text * 0.8;
  });
  return { height: y, areas, content: <>{parts}</> };
}

/** Each chord is a triangle of its three notes; neighbours share an edge, which is two common notes. */
function chordStrip(run: FigureRun<Lattice>, baseline: Lattice | undefined, measures: Measures, width: number, top: number, empty: boolean): Readonly<{ content: ReactElement; bottom: number }> {
  const { text, scale, tall } = measures;
  const { nodes, edges, path, corners } = run.figure;
  const minX = Math.min(...nodes.map((node) => node.x)) - 1;
  const maxX = Math.max(...nodes.map((node) => node.x)) + 1;
  const inset = corners ? text * 0.95 : 2;
  const unit = (width - inset * 2) / (maxX - minX);
  const height = Math.min(unit * 1.73, 150 * scale * tall);
  // Edges that skip a chord need room for an arc above and below the strip.
  const chordAt = new Map(nodes.map((node) => [node.id, node]));
  const skips = edges.some((edge) => Math.abs((chordAt.get(edge.from)?.x ?? 0) - (chordAt.get(edge.to)?.x ?? 0)) > 1);
  const band = skips ? text * 2.4 : 0;
  const upper = top + inset + band;
  const lower = upper + height;
  const px = (x: number): number => inset + (x - minX) * unit;
  const triangle = (x: number, up: boolean): readonly (readonly [number, number])[] => (up
    ? [[px(x), upper], [px(x + 1), lower], [px(x - 1), lower]]
    : [[px(x), lower], [px(x - 1), upper], [px(x + 1), upper]]);
  const nameAt = (node: Lattice["nodes"][number]): readonly [number, number] => [px(node.x), node.y === 0 ? upper + height * 0.68 : upper + height * 0.32];
  const source = path[0];
  const target = path[path.length - 1];
  const changed = baseline !== undefined && baseline.path.join() !== path.join();
  const tone = changed ? "accent" : "ink";
  const onPath = (from: string, to: string): boolean => path.some((id, at) => at > 0 && ((path[at - 1] === from && id === to) || (path[at - 1] === to && id === from)));
  const dash = dashOf(run, measures);
  return {
    bottom: lower + inset + band,
    content: (
      <>
        {!empty && chordAt.has(source) && <path className="mm-fill-ink" d={`${triangle(chordAt.get(source)!.x, chordAt.get(source)!.y === 0).map(([x, at], corner) => `${corner ? "L" : "M"}${round(x)} ${round(at)}`).join("")}Z`} />}
        {nodes.map((node) => <Path key={node.id} points={triangle(node.x, node.y === 0)} width={1.25 * scale} closed />)}
        {!empty && target !== source && chordAt.has(target) && <Path points={triangle(chordAt.get(target)!.x, chordAt.get(target)!.y === 0)} tone={tone} width={7 * scale} dash={dash} closed />}
        {edges.map((edge) => {
          const from = chordAt.get(edge.from);
          const to = chordAt.get(edge.to);
          if (!from || !to) return null;
          const used = !empty && onPath(edge.from, edge.to);
          const edgeTone = used ? tone : "edge";
          if (Math.abs(from.x - to.x) > 1) {
            const above = from.y === 1 || (from.y !== to.y && from.x > to.x);
            const edgeY = above ? upper : lower;
            const depth = (above ? -1 : 1) * band * 1.5;
            const middle = (px(from.x) + px(to.x)) / 2;
            return (
              <g key={`${edge.from}-${edge.to}`}>
                <path className={`mm-stroke-${edgeTone}`} d={`M${round(px(from.x))} ${round(edgeY)}Q${round(middle)} ${round(edgeY + depth)} ${round(px(to.x))} ${round(edgeY)}`} fill="none" strokeWidth={round((used ? 5 : 1.5) * scale)} />
                {!empty && used && <Label x={middle} y={edgeY + depth * 0.5 + (above ? -text * 0.35 : text * 1.05)} size={text} anchor="middle" tone={tone === "accent" ? "accent" : "ink"}>{edge.label}</Label>}
              </g>
            );
          }
          // The shared side of two neighbouring triangles runs between their two centres.
          const x = (px(from.x) + px(to.x)) / 2;
          const middleY = (upper + lower) / 2;
          const half = text * 0.82;
          return (
            <g key={`${edge.from}-${edge.to}`}>
              <rect className={`mm-stroke-${edgeTone} mm-fill-${used ? tone : "paper"}`} x={round(x - half)} y={round(middleY - half)} width={round(half * 2)} height={round(half * 2)} strokeWidth="1.5" />
              <Label x={x} y={middleY + text * 0.36} size={text} weight="bold" anchor="middle" tone={used ? "paper" : "ink"}>{edge.label}</Label>
            </g>
          );
        })}
        {nodes.map((node) => {
          const [x, at] = nameAt(node);
          const isSource = !empty && node.id === source;
          const isTarget = !empty && node.id === target && target !== source;
          return <Label key={node.id} x={x} y={at + text * 0.56} size={Math.min(text * 1.55, unit * 0.42)} weight="bold" anchor="middle" tone={isSource ? "paper" : isTarget && changed ? "accent" : "ink"}>{node.label}</Label>;
        })}
        {corners?.map((corner) => {
          const cx = px(corner.x);
          const cy = corner.y > 0.5 ? upper : lower;
          return (
            <g key={`${corner.x}-${corner.y}`}>
              <circle className="mm-stroke-ink mm-fill-paper" cx={round(cx)} cy={round(cy)} r={round(text * 0.9)} strokeWidth={round(1.5 * scale)} />
              <Label x={cx} y={cy + text * 0.36} size={text} weight="bold" anchor="middle">{corner.label}</Label>
            </g>
          );
        })}
      </>
    ),
  };
}

const pitchOf = (move: Lattice["moves"][number]): number => Math.max(0, pitchNames.indexOf(move.from));

function voiceMoves(run: FigureRun<Lattice>, baseline: Lattice | undefined, [low, high]: Extent, measures: Measures, left: number, width: number, top: number, height: number): ReactElement {
  const { text, scale } = measures;
  const moves = run.figure.moves.map((move) => ({ ...move, start: pitchOf(move) }));
  const at = (pitch: number): number => top + height - text - ((pitch - low) / Math.max(1, high - low)) * (height - text * 2);
  const x1 = left + text * 2.2;
  const x2 = left + width - text * 5;
  return (
    <>
      {moves.map((move) => {
        const known = baseline?.moves.some((other) => other.from === move.from && other.to === move.to && other.semitones === move.semitones) ?? true;
        const tone = known ? "ink" : "accent";
        const from = at(move.start);
        const to = at(move.start + move.semitones);
        return (
          <g key={move.from}>
            <Line x1={x1} y1={from} x2={x2} y2={to} tone={tone} width={3.5 * scale} dash={dashOf(run, measures)} />
            <Dot x={x1} y={from} r={5 * scale} />
            <Dot x={x2} y={to} r={5 * scale} tone={tone} />
            <Label x={left} y={from + text * 0.36} size={text} weight="bold">{move.from}</Label>
            <Label x={x2 + text * 0.9} y={to + text * 0.36} size={text} weight="bold" tone={tone}>{move.to}</Label>
            <Label x={left + width} y={to + text * 0.36} size={text} anchor="end" tone={tone}>{move.semitones === 0 ? "0" : `${move.semitones > 0 ? "+" : "−"}${Math.abs(move.semitones)}`}</Label>
          </g>
        );
      })}
    </>
  );
}
