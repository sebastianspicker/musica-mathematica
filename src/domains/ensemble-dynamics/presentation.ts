/** Drawings and sounds of the ensemble lessons, taken from the same simulated run as their readings. */
import type { FactorValue } from "../../curriculum/contracts";
import type { LessonPresentation, SoundEvent } from "../../curriculum/presentation";
import { click, pulseTimes, score } from "../support/sound";
import type { EnsembleConfig } from "./config";
import { clickConfig, delayConfig, lockInConfig, runSeconds } from "./evaluators";
import { simulateEnsemble } from "./model";

/** Each player gets a pitch from a pentatonic scale, so single players can be followed by ear. */
const playerHz = (player: number): number => 330 * 2 ** ([0, 2, 4, 7, 9][player % 5] / 12 + Math.floor(player / 5) / 2);

const ensemblePresentation = (configFor: (factors: Readonly<Record<string, FactorValue>>) => EnsembleConfig): LessonPresentation => ({
  figure: (factors) => {
    const config = configFor(factors);
    const { samples, finalPhases } = simulateEnsemble(config, runSeconds);
    const last = samples[samples.length - 1].coherence;
    return {
      kind: "curve",
      description: `Agreement r of ${config.musicianCount} players over ${runSeconds} seconds, starting at ${samples[0].coherence.toFixed(2)} and ending at ${last.toFixed(2)}. A circle shows where each player stands in the beat at the end.`,
      timing: { secondsPerUnit: 1 },
      x: { label: "Time", unit: "s", min: 0, max: runSeconds, ticks: [0, 2, 4, 6, 8] },
      y: { label: "Order parameter r", unit: null, min: 0, max: 1, ticks: [0, 0.5, 1] },
      series: [{ label: "r", points: samples.map((sample) => ({ x: sample.time, y: sample.coherence })) }],
      phases: { label: "Players at the end", positions: finalPhases },
    };
  },
  sound: (factors, seconds) => {
    const config = configFor(factors);
    const { beats } = simulateEnsemble(config, runSeconds);
    const gain = 0.9 / Math.sqrt(config.musicianCount);
    const players: SoundEvent[] = beats.flatMap((times, player) => times.map((at) => ({ ...click(at, false, playerHz(player)), gain })));
    const pulse = config.clickTrackStrength > 0 ? pulseTimes(60 / config.tempoBpm, seconds).map((at) => ({ ...click(at, false, 2200), gain: 0.35 })) : [];
    return score(
      `Every player clicks on their own beat, each at their own pitch.${pulse.length > 0 ? " The highest click is the external pulse." : ""}`,
      [...players, ...pulse],
      seconds,
    );
  },
});

export const lockInPresentation = ensemblePresentation(lockInConfig);
export const delayPresentation = ensemblePresentation(delayConfig);
export const clickPresentation = ensemblePresentation(clickConfig);
