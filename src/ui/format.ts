import type { FactorDefinition, FactorValue, ObservableRecord } from "../curriculum/contracts";

/** Prints a number with a real minus sign and never as minus zero. Large whole numbers get thousands separators. */
export function formatNumber(value: number, precision?: number): string {
  const text = precision !== undefined ? value.toFixed(precision) : String(Number(value.toFixed(3)));
  const unsigned = text.replace("-", "");
  const grouped = Math.abs(value) >= 10_000 ? unsigned.replace(/^\d+/, (digits) => digits.replace(/\B(?=(\d{3})+$)/g, ",")) : unsigned;
  return text.startsWith("-") && /[1-9]/.test(unsigned) ? `−${grouped}` : grouped;
}

/** Units that name counted things lose their plural after exactly one. */
const singular = new Map([["beats", "beat"], ["steps", "step"], ["events", "event"], ["pulses", "pulse"], ["semitones", "semitone"], ["cycles", "cycle"], ["values", "value"]]);

/** A value and its unit, kept apart so that the page can set them in different sizes. */
export type Reading = Readonly<{ value: string; unit: string | null }>;

function reading(value: string, unit: string | null | undefined): Reading {
  return { value, unit: unit ? (/^[+−]?1$/.test(value) ? singular.get(unit) ?? unit : unit) : null };
}

const joined = ({ value, unit }: Reading): string => (unit === null ? value : unit === "%" ? `${value}%` : `${value} ${unit}`);

export function observableReading(observable: ObservableRecord): Reading {
  const { value, precision, unit } = observable;
  return reading(typeof value === "number" ? formatNumber(value, precision) : value, unit);
}

export function formatObservable(observable: ObservableRecord): string {
  return joined(observableReading(observable));
}

const decimalsOf = (value: number): number => String(value).split(".")[1]?.length ?? 0;

/** Decimals that every value of a setting is written with, so that 0.60 stands next to 0.35. */
export function factorDecimals(value: number, step: number): number {
  return Math.min(6, Math.max(decimalsOf(step), decimalsOf(value)));
}

export function factorReading(value: FactorValue | undefined, definition?: FactorDefinition): Reading {
  if (value === undefined) return reading("Not recorded", null);
  if (typeof value === "boolean") return reading(value ? "On" : "Off", null);
  if (typeof value === "number") {
    return definition?.kind === "number" ? reading(formatNumber(value, factorDecimals(value, definition.step)), definition.unit) : reading(formatNumber(value), null);
  }
  const option = definition?.kind === "select" ? definition.options.find((candidate) => candidate.value === value) : undefined;
  return reading(option?.label ?? value, null);
}

export function formatFactorValue(value: FactorValue | undefined, definition?: FactorDefinition): string {
  return joined(factorReading(value, definition));
}

/** Signed difference of two numbers, or null when there is none to state. */
export function differenceReading(from: number | string | boolean | undefined, to: number | string | boolean | undefined, unit: string | null | undefined, precision?: number): Reading | null {
  if (typeof from !== "number" || typeof to !== "number") return null;
  // Taken from the numbers as they are written, so that a learner who subtracts them gets the same.
  const written = (value: number): number => Number(value.toFixed(precision ?? 3));
  const text = formatNumber(written(to) - written(from), precision);
  if (!/[1-9]/.test(text)) return null;
  return reading(to > from ? `+${text}` : text, unit === "%" ? "points" : unit);
}

export function factorDifference(factor: FactorDefinition, from: FactorValue | undefined, to: FactorValue | undefined): Reading | null {
  if (factor.kind !== "number" || typeof from !== "number" || typeof to !== "number") return null;
  return differenceReading(from, to, factor.unit, Math.max(factorDecimals(from, factor.step), factorDecimals(to, factor.step)));
}

export const formatReading = joined;

/** Names the setting that tells one run from another, such as "Tempo 120 BPM". */
export function runCaption(factor: FactorDefinition, value: FactorValue | undefined): string {
  const text = formatFactorValue(value, factor);
  return factor.kind === "select" ? text : `${factor.label} ${factor.kind === "toggle" ? text.toLowerCase() : text}`;
}
