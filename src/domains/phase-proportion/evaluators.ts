import {
  bpmToPeriodSeconds,
  circularPhaseDifference,
  greatestCommonDivisor,
  leastCommonMultiple,
  normalizeCircularPhase,
  phaseAtTime,
} from "./model";
import { axes, readNumber, observable, result } from "../support/evaluation";
import type { EvaluationOutput, FactorValue, TracePoint } from "../../curriculum/contracts";

type Factors = Readonly<Record<string, FactorValue>>;

export function evaluateFromBpmToPeriod(factors: Factors): EvaluationOutput {
  const bpm = readNumber(factors, "bpm");
  const beatsPerBar = Math.round(readNumber(factors, "beatsPerBar"));
  const period = bpmToPeriodSeconds(bpm);
  return result({
    headline: "Length of one beat",
    result: `${period.toFixed(3)} seconds per beat`,
    observables: [
      observable({ id: "period", label: "Beat", value: period, unit: "s", claimId: "math.identity", precision: 3 }),
      observable({ id: "barDuration", label: "Bar", value: period * beatsPerBar, unit: "s", claimId: "math.identity", precision: 3 }),
    ],
    trace: Array.from({ length: beatsPerBar + 1 }, (_, index) => ({ x: index + 1, y: index * period, series: "Beat onsets in one bar" })),
    visualKind: "pulse",
    annotation: "The beat length follows exactly from the tempo. A played beat varies around it.",
    traceAxes: axes("Beat", null, "Time", "s"),
  });
}

/** The shared cycle and everything that follows from the two pulse counts. */
export function polyrhythm(factors: Factors) {
  const pulseA = Math.round(readNumber(factors, "pulseA"));
  const pulseB = Math.round(readNumber(factors, "pulseB"));
  const cycleSeconds = bpmToPeriodSeconds(readNumber(factors, "bpm"));
  const meetings = greatestCommonDivisor(pulseA, pulseB);
  return { pulseA, pulseB, cycleSeconds, meetings, subdivisions: leastCommonMultiple(pulseA, pulseB) };
}

export function evaluatePolyrhythmReturnTimes(factors: Factors): EvaluationOutput {
  const { pulseA, pulseB, cycleSeconds, meetings, subdivisions } = polyrhythm(factors);
  const layer = (pulses: number, y: number, series: string): TracePoint[] => (
    Array.from({ length: pulses }, (_, index) => ({ x: (index * subdivisions) / pulses, y, series }))
  );
  const returnSeconds = cycleSeconds / meetings;
  return result({
    headline: `${pulseA} against ${pulseB}`,
    result: `The layers meet every ${returnSeconds.toFixed(3)} seconds`,
    observables: [
      observable({ id: "returnSeconds", label: "Layers next meet after", value: returnSeconds, unit: "s", claimId: "math.identity", precision: 3 }),
      observable({ id: "lcm", label: "Subdivisions in one cycle", value: subdivisions, unit: null, claimId: "math.identity", precision: 0 }),
      observable({ id: "gcd", label: "Meetings in one cycle", value: meetings, unit: null, claimId: "math.identity", precision: 0 }),
      observable({ id: "cycleSeconds", label: "Shared cycle", value: cycleSeconds, unit: "s", claimId: "math.identity", precision: 3 }),
    ],
    trace: [...layer(pulseA, 1, "Layer A"), ...layer(pulseB, 0, "Layer B")],
    visualKind: "pulse",
    annotation: "Both layers start together and meet as often as their greatest common divisor says. Accent and the metre a listener hears are not computed.",
    traceAxes: axes("Subdivision", null, "Layer", null),
  });
}

/** A phase that would be shown as 1.000 is the start of the cycle again. */
function belowOne(phase: number): number {
  return phase >= 0.9995 ? 0 : phase;
}

/** Both phases at the chosen moment and the signed shortest way from A to B, in cycles. */
export function phasePair(factors: Factors) {
  const elapsed = readNumber(factors, "elapsed");
  const phaseA = phaseAtTime(elapsed, readNumber(factors, "periodA"));
  const phaseB = normalizeCircularPhase(phaseAtTime(elapsed, readNumber(factors, "periodB")) + readNumber(factors, "offset"));
  return { phaseA: belowOne(phaseA), phaseB: belowOne(phaseB), difference: circularPhaseDifference(phaseA, phaseB) };
}

export function evaluatePhaseOnTheCircle(factors: Factors): EvaluationOutput {
  const { phaseA, phaseB, difference } = phasePair(factors);
  const apart = Math.abs(difference).toFixed(3);
  return result({
    headline: "Shortest way from A to B",
    result: difference === 0 ? "A and B are at the same point" : `B is ${apart} cycles ${difference > 0 ? "ahead" : "behind"}`,
    observables: [
      observable({ id: "phaseDifference", label: "Signed difference", value: difference, unit: "cycles", claimId: "math.identity", precision: 3 }),
      observable({ id: "phaseA", label: "Phase of A", value: phaseA, unit: "cycles", claimId: "math.identity", precision: 3 }),
      observable({ id: "phaseB", label: "Phase of B", value: phaseB, unit: "cycles", claimId: "math.identity", precision: 3 }),
    ],
    trace: [
      { x: phaseA, y: 1, series: "Phase A" },
      { x: phaseB, y: 1, series: "Phase B" },
    ],
    visualKind: "phase",
    annotation: "A positive difference means B is ahead. At exactly half a cycle both ways round are equally short.",
    traceAxes: axes("Phase", "cycles", "Radius", null),
  });
}
