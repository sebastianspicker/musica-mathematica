/** Phase-oscillator model of an ensemble: every player keeps a tempo and adjusts toward the players they hear. */
import { assertNonNegativeFinite, assertPositiveFinite } from "../../shared/numeric/validation";
import { createSeededRandom } from "../../shared/numeric/random";
import { assertValidEnsembleConfig, type EnsembleConfig, type Topology } from "./config";

const TAU = Math.PI * 2;
/** Weight of players in other sections; a section is two neighbouring players. */
export const otherSectionWeight = 0.35;
/** Delay variation that halves the peer pull. A rule chosen for teaching, not a measurement. */
export const halvingJitterSeconds = 0.02;

/** State of the whole ensemble at one moment. */
export type EnsembleMetrics = Readonly<{
  /** Length of the mean phase vector: 1 when all phases coincide, near 0 when they spread around the cycle. */
  coherence: number;
  /** Root mean square distance from the mean phase, in radians. */
  phaseSpread: number;
}>;

export type EnsembleSample = EnsembleMetrics & Readonly<{ time: number }>;

export type SimulationResult = Readonly<{
  samples: readonly EnsembleSample[];
  /** Position of each player in the beat at the end, in turns from 0 up to 1. */
  finalPhases: readonly number[];
  /** Times at which each player starts a beat. */
  beats: readonly (readonly number[])[];
}>;

const radiansPerSecond = (bpm: number): number => (bpm / 60) * TAU;

/** How strongly the player `to` listens to the player `from`. */
export function listeningWeight(topology: Topology, from: number, to: number): number {
  if (from === to) return 0;
  if (topology === "leader-follower") return from === 0 ? 1 : 0;
  if (topology === "sections") return Math.floor(from / 2) === Math.floor(to / 2) ? 1 : otherSectionWeight;
  return 1;
}

const playersHeard = ({ topology, musicianCount }: EnsembleConfig): number => (
  topology === "leader-follower" ? 1 : musicianCount - 1
);

/** Share of the peer pull that survives a varying delay. It does not depend on the delay itself. */
export function jitterGain(jitterSeconds: number): number {
  return 1 / (1 + jitterSeconds / halvingJitterSeconds);
}

/** Peer pull as a share of the strongest pull that peers and an external pulse can exert together. */
export function peerPullShare(config: EnsembleConfig): number {
  assertValidEnsembleConfig(config);
  const peers = config.couplingStrength * jitterGain(config.jitterSeconds) * Math.sqrt(playersHeard(config));
  const total = peers + config.clickTrackStrength;
  return total === 0 ? 0 : peers / total;
}

/**
 * Natural tempi as offsets from -1 to 1. They are unequally spaced and shuffled, because evenly spaced tempi
 * in player order line up again at regular intervals and would look like agreement.
 */
export function naturalTempoOffsets(count: number, topology: Topology): number[] {
  const raw = Array.from({ length: count }, (_, index) => Math.tan(1.2 * ((2 * (index + 0.5)) / count - 1)));
  const widest = Math.abs(raw[0]);
  const offsets = raw.map((value) => value / widest);
  const random = createSeededRandom(2026);
  for (let index = count - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [offsets[index], offsets[other]] = [offsets[other], offsets[index]];
  }
  if (topology === "leader-follower") {
    // The leader keeps the tempo nearest the middle, so followers are not asked to chase an extreme.
    const middle = offsets.reduce((best, value, index) => (Math.abs(value) < Math.abs(offsets[best]) ? index : best), 0);
    [offsets[0], offsets[middle]] = [offsets[middle], offsets[0]];
  }
  return offsets;
}

function initialPhase(index: number, count: number): number {
  return (TAU * index) / count + 0.41 * Math.sin((index + 1) * 1.73);
}

/** Smooth, repeatable variation from -1 to 1 for one listening path. */
function delayVariation(from: number, to: number, time: number): number {
  const frame = Math.floor(time / 0.025);
  const blend = time / 0.025 - frame;
  const previous = pathNoise(from, to, frame);
  return previous + (pathNoise(from, to, frame + 1) - previous) * blend * blend * (3 - 2 * blend);
}

function pathNoise(from: number, to: number, frame: number): number {
  const sine = Math.sin((from + 1) * 12.9898 + (to + 1) * 78.233 + (frame + 1) * 37.719) * 43758.5453;
  return (sine - Math.floor(sine)) * 2 - 1;
}

export function phaseMetrics(phases: ArrayLike<number>): EnsembleMetrics {
  let x = 0;
  let y = 0;
  for (let index = 0; index < phases.length; index += 1) {
    x += Math.cos(phases[index]);
    y += Math.sin(phases[index]);
  }
  const center = Math.atan2(y, x);
  let squared = 0;
  for (let index = 0; index < phases.length; index += 1) {
    const error = Math.atan2(Math.sin(phases[index] - center), Math.cos(phases[index] - center));
    squared += error * error;
  }
  return { coherence: Math.hypot(x, y) / phases.length, phaseSpread: Math.sqrt(squared / phases.length) };
}

/**
 * Phases are kept unwrapped, one row per step, so a delayed phase between two steps is a plain interpolation.
 * Before the start every player runs freely at their own tempo.
 */
export function delayedPhase(rows: readonly Float64Array[], velocities: ArrayLike<number>, player: number, time: number, stepSeconds: number): number {
  if (time <= 0) return rows[0][player] + velocities[player] * time;
  const position = Math.min(time / stepSeconds, rows.length - 1);
  const row = Math.min(Math.floor(position), rows.length - 1);
  const next = rows[Math.min(row + 1, rows.length - 1)];
  return rows[row][player] + (next[player] - rows[row][player]) * (position - row);
}

export function simulateEnsemble(config: EnsembleConfig, durationSeconds: number, stepSeconds = 0.01): SimulationResult {
  assertValidEnsembleConfig(config);
  assertNonNegativeFinite("durationSeconds", durationSeconds);
  assertPositiveFinite("stepSeconds", stepSeconds);

  const { musicianCount: count, topology, latencySeconds, jitterSeconds, clickTrackStrength } = config;
  const players = Array.from({ length: count }, (_, index) => index);
  const clickVelocity = radiansPerSecond(config.tempoBpm);
  const velocities = naturalTempoOffsets(count, topology)
    .map((offset) => clickVelocity + offset * radiansPerSecond(config.tempoSpreadBpm));
  const pull = (config.couplingStrength * jitterGain(jitterSeconds)) / Math.sqrt(playersHeard(config));
  const heard = players.map((to) => players
    .map((from) => ({ from, weight: pull * listeningWeight(topology, from, to) }))
    .filter(({ weight }) => weight !== 0));

  const rows = [Float64Array.from(players, (index) => initialPhase(index, count))];
  const stepCount = Math.round(durationSeconds / stepSeconds);
  const sampleEvery = Math.max(1, Math.round(0.1 / stepSeconds));
  const samples: EnsembleSample[] = [{ time: 0, ...phaseMetrics(rows[0]) }];
  const beats: number[][] = players.map(() => []);

  const sines = new Float64Array(count);
  const cosines = new Float64Array(count);
  for (let step = 0; step < stepCount; step += 1) {
    const time = step * stepSeconds;
    const current = rows[step];
    const next = new Float64Array(count);
    if (jitterSeconds === 0) {
      // With a steady delay each player is heard the same way by everyone, so one lookup per player is enough.
      for (const from of players) {
        const phase = delayedPhase(rows, velocities, from, time - latencySeconds, stepSeconds);
        sines[from] = Math.sin(phase);
        cosines[from] = Math.cos(phase);
      }
    }
    for (const to of players) {
      let sine = 0;
      let cosine = 0;
      for (const { from, weight } of heard[to]) {
        if (jitterSeconds > 0) {
          const delay = Math.max(0, latencySeconds + jitterSeconds * delayVariation(from, to, time));
          const phase = delayedPhase(rows, velocities, from, time - delay, stepSeconds);
          sines[from] = Math.sin(phase);
          cosines[from] = Math.cos(phase);
        }
        sine += weight * sines[from];
        cosine += weight * cosines[from];
      }
      // Sum of weight * sin(heard phase - own phase), written out with the angle difference identity.
      const peers = sine * Math.cos(current[to]) - cosine * Math.sin(current[to]);
      const click = clickTrackStrength * Math.sin(clickVelocity * time - current[to]);
      next[to] = current[to] + (velocities[to] + peers + click) * stepSeconds;
    }
    rows.push(next);
    for (const player of players) {
      const turn = Math.floor(next[player] / TAU);
      if (turn > Math.floor(current[player] / TAU)) {
        beats[player].push(time + ((turn * TAU - current[player]) / (next[player] - current[player])) * stepSeconds);
      }
    }
    if ((step + 1) % sampleEvery === 0) samples.push({ time: (step + 1) * stepSeconds, ...phaseMetrics(next) });
  }

  const finalPhases = Array.from(rows[rows.length - 1], (phase) => ((phase / TAU) % 1 + 1) % 1);
  return { samples, finalPhases, beats };
}

/** Mean state over the later part of a run, after the start has worn off. */
export function settledMetrics(samples: readonly EnsembleSample[], fromSeconds: number): EnsembleMetrics {
  const settled = samples.filter((sample) => sample.time >= fromSeconds - 1e-9);
  const mean = (read: (sample: EnsembleSample) => number) => settled.reduce((sum, sample) => sum + read(sample), 0) / settled.length;
  return { coherence: mean((sample) => sample.coherence), phaseSpread: mean((sample) => sample.phaseSpread) };
}
