/** Drawings and sounds of the phase-and-proportion lessons, computed from the same model as their results. */
import type { FigureSpec, LessonPresentation } from "../../curriculum/presentation";
import { readNumber } from "../support/evaluation";
import { click, pulseTimes, score } from "../support/sound";
import { phasePair, polyrhythm } from "./evaluators";
import { bpmToPeriodSeconds, normalizeCircularPhase } from "./model";

/** The playback window of these lessons; drawing and sound cover the same stretch of time. */
const windowSeconds = 8;

export const fromBpmToPeriodPresentation: LessonPresentation = {
  figure: (factors) => {
    const bpm = readNumber(factors, "bpm");
    const beatsPerBar = Math.round(readNumber(factors, "beatsPerBar"));
    const period = bpmToPeriodSeconds(bpm);
    return {
      kind: "lanes",
      description: `${windowSeconds} seconds at ${bpm} BPM: a beat every ${period.toFixed(3)} seconds and a bar line ${beatsPerBar === 1 ? "on every beat" : `every ${beatsPerBar} beats`}.`,
      timing: { secondsPerUnit: 1 },
      time: { label: "Time", unit: "s", min: 0, max: windowSeconds, ticks: [0, 2, 4, 6, 8] },
      lanes: [{
        label: `${bpm} BPM`,
        events: pulseTimes(period, windowSeconds).map((at, index) => ({ at, weight: index % beatsPerBar === 0 ? 1 : 0.5 })),
      }],
      spans: [
        { from: 0, to: period, label: `beat ${period.toFixed(3)} s` },
        { from: 0, to: period * beatsPerBar, label: `bar ${(period * beatsPerBar).toFixed(3)} s` },
      ],
    };
  },
  sound: (factors, seconds) => {
    const bpm = readNumber(factors, "bpm");
    const beatsPerBar = Math.round(readNumber(factors, "beatsPerBar"));
    return score(
      `A click on every beat at ${bpm} BPM, higher at the start of each bar.`,
      pulseTimes(bpmToPeriodSeconds(bpm), seconds).map((at, index) => click(at, index % beatsPerBar === 0)),
      seconds,
    );
  },
};

export const polyrhythmPresentation: LessonPresentation = {
  figure: (factors) => {
    const { pulseA, pulseB, cycleSeconds, meetings, subdivisions } = polyrhythm(factors);
    const lane = (label: string, pulses: number) => ({
      label,
      events: Array.from({ length: pulses }, (_, index) => ({ at: index / pulses, weight: (index * meetings) % pulses === 0 ? 1 : 0.5 })),
    });
    return {
      kind: "lanes",
      description: `One shared cycle with ${pulseA} pulses in layer A and ${pulseB} in layer B on ${subdivisions} subdivisions. The layers meet ${meetings === 1 ? "once, at the start" : `${meetings} times`}.`,
      timing: { secondsPerUnit: cycleSeconds, loop: 1 },
      time: { label: "Shared cycle", unit: null, min: 0, max: 1, ticks: Array.from({ length: meetings + 1 }, (_, index) => index / meetings) },
      lanes: [lane(`A: ${pulseA}`, pulseA), lane(`B: ${pulseB}`, pulseB)],
    };
  },
  sound: (factors, seconds) => {
    const { pulseA, pulseB, cycleSeconds } = polyrhythm(factors);
    return score(
      `Layer A with ${pulseA} high clicks and layer B with ${pulseB} low clicks in every cycle.`,
      [
        ...pulseTimes(cycleSeconds / pulseA, seconds).map((at) => click(at, false, 1320)),
        ...pulseTimes(cycleSeconds / pulseB, seconds).map((at) => click(at, false, 660)),
      ],
      seconds,
    );
  },
};

export const phaseOnTheCirclePresentation: LessonPresentation = {
  figure: (factors): FigureSpec => {
    const { phaseA, phaseB, difference } = phasePair(factors);
    return {
      kind: "circle",
      description: `Two hands on one cycle: A at ${phaseA.toFixed(3)} and B at ${phaseB.toFixed(3)} of the way round. The shortest way from A to B is ${Math.abs(difference).toFixed(3)} cycles ${difference < 0 ? "backwards" : "forwards"}.`,
      steps: null,
      groups: [
        { label: "A", role: "source", shape: "hand", positions: [phaseA] },
        { label: "B", role: "result", shape: "hand", positions: [phaseB] },
      ],
      arc: { from: phaseA, turns: difference, label: difference === 0 ? "A and B meet" : `A to B: ${difference > 0 ? "+" : ""}${difference.toFixed(3)}` },
    };
  },
  sound: (factors, seconds) => {
    const periodA = readNumber(factors, "periodA");
    const periodB = readNumber(factors, "periodB");
    // B passes its zero when elapsed / periodB + offset is a whole number.
    const firstB = normalizeCircularPhase(-readNumber(factors, "offset")) * periodB;
    return score(
      "A high click each time A completes a cycle and a low click each time B does.",
      [
        ...pulseTimes(periodA, seconds).map((at) => click(at, false, 1320)),
        ...pulseTimes(periodB, seconds, firstB).map((at) => click(at, false, 660)),
      ],
      seconds,
    );
  },
};
