import {
  analyzeRhythm,
  euclideanRhythm,
  onsetIntervals,
  onsetStrengths,
  rankMeterCandidates,
  rotateRhythm,
  strongestBin,
  strongestLag,
  tempoCandidates,
  type MeterCandidate,
} from "./model";
import {
  axes,
  readNumber,
  observable,
  result,
  readString,
  SYNTHETIC_PROVENANCE,
} from "../support/evaluation";
import type { EvaluationOutput, FactorValue } from "../../curriculum/contracts";

type Factors = Readonly<Record<string, FactorValue>>;

/** The rotated Euclidean pattern as ones and zeros. More onsets than steps are cut to one per step. */
export function cyclePattern(factors: Factors): number[] {
  const steps = Math.max(1, Math.round(readNumber(factors, "steps")));
  const pulses = Math.min(steps, Math.max(0, Math.round(readNumber(factors, "pulses"))));
  const rotation = Math.round(readNumber(factors, "rotation"));
  return rotateRhythm(euclideanRhythm(pulses, steps), rotation);
}

export function evaluateCyclesAndEuclideanRhythm(factors: Factors): EvaluationOutput {
  const pattern = cyclePattern(factors);
  const { pulseCount, density } = analyzeRhythm(pattern);
  return result({
    headline: "Onset pattern",
    result: pattern.join(" "),
    observables: [
      observable({ id: "pattern", label: "Onset pattern", value: pattern.join(" "), unit: null, claimId: "math.identity" }),
      observable({ id: "intervals", label: "Steps between onsets", value: onsetIntervals(pattern).join("-") || "none", unit: null, claimId: "math.identity" }),
      observable({ id: "onsets", label: "Onsets", value: pulseCount, unit: null, claimId: "math.identity", precision: 0 }),
      observable({ id: "density", label: "Share of steps with an onset", value: density, unit: null, claimId: "math.identity", precision: 3 }),
    ],
    trace: pattern.map((value, index) => ({ x: index + 1, y: value, series: "Onset pattern" })),
    visualKind: "pulse",
    annotation: "Accent, tempo and the way a listener groups the onsets are not part of the pattern. For listening, every step lasts 0.2 s and an onset on step 1 is accented.",
    traceAxes: axes("Step", null, "1 = onset, 0 = rest", null),
  });
}

/** Ranked equal divisions of the cycle, with every candidate that shares the best score above chance. */
function meterRanking(pattern: readonly number[]) {
  const candidates = rankMeterCandidates(pattern);
  const best = candidates.length > 0 ? candidates[0].score : 0;
  return { candidates, top: best > 0 ? candidates.filter((candidate) => candidate.score === best) : [] };
}

/** How well the pattern lines up with itself, with its strongest lag. */
export function selfOverlap(factors: Factors) {
  const pattern = cyclePattern(factors);
  const { pulseCount, autocorrelation, spectrum } = analyzeRhythm(pattern);
  return { pattern, pulseCount, autocorrelation, spectrum, strongest: strongestLag(autocorrelation) };
}

export function evaluateAutocorrelationSpectrumMeter(factors: Factors): EvaluationOutput {
  const { pattern, pulseCount, autocorrelation, spectrum, strongest } = selfOverlap(factors);
  const { candidates, top } = meterRanking(pattern);
  const bin = strongestBin(spectrum);
  const named = (candidate: MeterCandidate) => `${candidate.beats} beats of ${candidate.subdivisionsPerBeat} steps`;
  const topMeter = top.map(named).join(" or ") || "none above chance";
  return result({
    headline: "Best-fitting metre",
    result: topMeter,
    observables: [
      observable({ id: "strongestLag", label: "Strongest lag", value: strongest ? `${strongest.lag} ${strongest.lag === 1 ? "step" : "steps"} (${strongest.overlap} of ${pulseCount} onsets line up)` : "none", unit: null, claimId: "math.identity" }),
      observable({ id: "topMeter", label: "Best-fitting metre", value: topMeter, unit: null, claimId: "heuristic.transparent" }),
      observable({ id: "ranking", label: "Metre scores", value: candidates.map((candidate) => `${named(candidate)}: ${candidate.score.toFixed(2)}`).join(" · ") || `none, ${pattern.length} steps do not split into 2 to 7 equal beats of at least two steps`, unit: null, claimId: "heuristic.transparent" }),
      observable({ id: "spectralBin", label: "Strongest repeating component", value: bin === null ? "none" : `${bin} ${bin === 1 ? "cycle" : "cycles"} per pattern`, unit: null, claimId: "model.deterministic" }),
    ],
    trace: autocorrelation.map((value, index) => ({ x: index, y: value, series: "Overlap" })),
    visualKind: "pulse",
    annotation: "A metre score is 0 when onsets fall on the beats no more often than by chance and 1 when all of them do. Only 2 to 7 equal beats of at least two steps are tried, and what a listener feels is not computed.",
    traceAxes: axes("Lag", "steps", "Onsets that line up", null),
  });
}

/** Sixteen onset strengths half a beat apart; an event is kept when it reaches the threshold. */
export function onsetEvents(factors: Factors) {
  const halfBeat = 30 / readNumber(factors, "tempoBpm");
  const threshold = readNumber(factors, "threshold");
  const events = onsetStrengths.map((strength, index) => ({ at: index * halfBeat, strength, kept: strength >= threshold }));
  return { events, halfBeat, threshold, durationSeconds: events.length * halfBeat };
}

export function evaluateRecordedOnsetHypotheses(factors: Factors): EvaluationOutput {
  const tempo = readNumber(factors, "tempoBpm");
  const family = readString(factors, "meterBias");
  const { events } = onsetEvents(factors);
  const kept = events.filter((event) => event.kept);
  // Each candidate splits the eight beats into equal bars.
  const beatsPerBar = (candidate: MeterCandidate) => candidate.subdivisionsPerBeat / 2;
  const divisor = family === "duple" ? 2 : family === "triple" ? 3 : 1;
  const inFamily = (candidate: MeterCandidate) => beatsPerBar(candidate) % divisor === 0;
  const { candidates, top } = meterRanking(events.map((event) => (event.kept ? 1 : 0)));
  const ranked = candidates.filter(inFamily);
  const topMeter = ranked.length === 0
    ? "none, 8 beats do not split into bars of 3"
    : top.length === 0 ? "none above chance" : `${top.map(beatsPerBar).join(" or ")} beats per bar`;
  const tempos = tempoCandidates(tempo, family).map((candidate) => Number(candidate.toFixed(1)));
  const point = (event: (typeof events)[number], series: string) => ({ x: event.at, y: event.strength, series });
  return result({
    headline: "Events and candidates",
    result: `${kept.length} of ${events.length} events reach the threshold`,
    observables: [
      observable({ id: "onsetCount", label: "Events that reach the threshold", value: kept.length, unit: null, claimId: "hypothesis.transcription", precision: 0 }),
      observable({ id: "meter1", label: "Strongest metre candidate", value: topMeter, unit: null, claimId: "hypothesis.transcription" }),
      observable({ id: "meterScores", label: "Metre scores", value: ranked.map((candidate) => `${beatsPerBar(candidate)} beats per bar: ${candidate.score.toFixed(2)}`).join(" · ") || "none", unit: null, claimId: "hypothesis.transcription" }),
      observable({ id: "tempoCandidates", label: "Tempo candidates", value: `${tempos.join(", ")} BPM`, unit: null, claimId: "hypothesis.transcription" }),
    ],
    trace: [
      ...events.map((event) => point(event, "Onset strength")),
      ...kept.map((event) => point(event, "Kept events")),
    ],
    visualKind: "pulse",
    annotation: "The 16 onset strengths are made up, half a beat apart, and strongest where bars of four beats begin. The tempo candidates are worked out from the known tempo (only 40 to 220 BPM is listed), so nothing is estimated here; a metre score is 0 at chance and 1 when every kept event starts a bar.",
    traceAxes: axes("Time", "s", "Onset strength", null),
    provenance: SYNTHETIC_PROVENANCE,
  });
}
