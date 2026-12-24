/** Shared measures and scales of the lesson drawings. One unit is one CSS pixel. */
import type { FigureAxis, FigureKind, FigureSpec } from "../../curriculum/presentation";

export type FigureRun<Spec = FigureSpec> = Readonly<{
  label: string;
  /** The setting that tells this run from the other, such as "120 BPM". */
  caption: string;
  recorded: boolean;
  figure: Spec;
}>;

export type SpecOf<Kind extends FigureKind> = Extract<FigureSpec, { kind: Kind }>;

export type Measures = Readonly<{
  width: number;
  /** Text size. It never falls below 13 px, because the drawing is made at its displayed width. */
  text: number;
  /** Factor for line widths and heights. */
  scale: number;
  narrow: boolean;
  /** Share of their usual height that plots take; below 1 where a screen is too low for the whole drawing. */
  tall: number;
}>;

export function measuresFor(width: number, large: boolean, tall = 1): Measures {
  const bounded = Math.max(280, Math.round(width));
  // A window made narrow while presenting shows the ordinary page.
  if (large && bounded >= 560) {
    // Grows with the picture, so that a projector shows the same drawing at any resolution.
    const text = Math.min(40, Math.max(15, Math.round(bounded / 49)));
    return { width: bounded, text, scale: text / 17.3, narrow: false, tall };
  }
  if (bounded < 560) return { width: bounded, text: 13, scale: 0.75, narrow: true, tall };
  return { width: bounded, text: bounded < 900 ? 15 : 16, scale: 1, narrow: false, tall };
}

export const round = (value: number): number => Math.round(value * 100) / 100;

/** The second colour marks what differs from the first run, so equal parts of a second run stay black. */
export const differs = (part: unknown, before: unknown): boolean => before !== undefined && JSON.stringify(part) !== JSON.stringify(before);

export const same = (left: number, right: number): boolean => Math.abs(left - right) <= 1e-6 * Math.max(1, Math.abs(left), Math.abs(right));

/** One axis that covers every run, so equal positions mean equal values. */
export function sharedAxis(axes: readonly FigureAxis[]): FigureAxis {
  const min = Math.min(...axes.map((axis) => axis.min));
  const max = Math.max(...axes.map((axis) => axis.max));
  const widest = axes.find((axis) => axis.min === min && axis.max === max)
    ?? axes.reduce((best, axis) => (axis.max - axis.min > best.max - best.min ? axis : best));
  const ticks = widest.ticks?.filter((tick) => tick >= min && tick <= max);
  return { ...widest, min, max, ticks: ticks?.length ? ticks : roundTicks(min, max) };
}

/** Four to eight round numbers inside the range. */
export function roundTicks(min: number, max: number): readonly number[] {
  if (!(max > min)) return [min];
  const rough = (max - min) / 6;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = power * ([1, 2, 5].find((factor) => factor * power >= rough) ?? 10);
  const first = Math.ceil(min / step - 1e-9);
  const last = Math.floor(max / step + 1e-9);
  return Array.from({ length: last - first + 1 }, (_, index) => Number(((first + index) * step).toPrecision(12)));
}

export function linearScale(axis: FigureAxis, from: number, to: number): (value: number) => number {
  const span = axis.max - axis.min || 1;
  return (value) => from + ((value - axis.min) / span) * (to - from);
}

export type Extent = readonly [from: number, to: number];

/** Ticks whose labels keep `gap` between them. The last one stays, because it carries the unit. */
export function spacedTicks(ticks: readonly number[], extentOf: (tick: number) => Extent, gap: number): readonly number[] {
  const kept: number[] = [];
  const last = ticks[ticks.length - 1];
  let end = -Infinity;
  for (const tick of ticks) {
    const [from, to] = extentOf(tick);
    if (from < end + gap || tick !== last && to + gap > extentOf(last)[0]) continue;
    kept.push(tick);
    end = to;
  }
  return kept;
}

/** Estimated width of bold text in the drawing's font. */
export const textWidth = (content: string, size: number): number => content.length * size * 0.56;

/** Breaks text into lines of at most `width`, first after commas and then, where a piece is still too long, at spaces. */
export function linesOf(content: string, width: number, size: number): readonly string[] {
  const filled = (pieces: readonly string[], joint: string): string[] => pieces.reduce<string[]>((lines, piece) => {
    const longer = lines.length > 0 ? `${lines[lines.length - 1]}${joint}${piece}` : piece;
    return lines.length > 0 && textWidth(longer, size) <= width ? [...lines.slice(0, -1), longer] : [...lines, piece];
  }, []);
  return filled(content.split(", "), ", ").flatMap((line, index, all) => {
    const whole = index < all.length - 1 ? `${line},` : line;
    return textWidth(whole, size) <= width ? [whole] : filled(whole.split(" "), " ");
  });
}

export function tickLabel(value: number): string {
  const text = Number.isInteger(value) && Math.abs(value) >= 10_000 ? value.toLocaleString("en-US") : String(Number(value.toFixed(3)));
  return text.replace("-", "−");
}
