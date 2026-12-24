import { audibleRangeHz, maximumSoundEvents, type LessonSound, type SoundEvent } from "../../curriculum/presentation";

/** A short tick. The accent is higher and louder, so a group of beats can be heard. */
export function click(at: number, accent = false, frequencyHz = 880): SoundEvent {
  return { at, duration: 0.05, frequencyHz: accent ? frequencyHz * 1.5 : frequencyHz, gain: accent ? 1 : 0.6 };
}

export function tone(at: number, duration: number, frequencyHz: number, gain = 0.6): SoundEvent {
  return { at, duration, frequencyHz, gain };
}

/** Times `first, first + every, …` inside the playback window. */
export function pulseTimes(every: number, seconds: number, first = 0): number[] {
  const count = Math.max(0, Math.min(maximumSoundEvents, Math.ceil((seconds - first) / every - 1e-9)));
  return Array.from({ length: count }, (_, index) => first + index * every);
}

/** Equal-tempered frequency of a pitch class counted from C, starting in the octave of middle C. */
export function pitchClassHz(semitonesAboveC: number): number {
  return 440 * 2 ** ((semitonesAboveC - 9) / 12);
}

/** Orders events, drops what cannot be played, and shortens notes that would outlast playback. */
export function score(description: string, events: readonly SoundEvent[], seconds: number): LessonSound {
  const playable = events
    .filter((event) => event.at >= 0 && event.at < seconds
      && event.frequencyHz >= audibleRangeHz.min && event.frequencyHz <= audibleRangeHz.max)
    .sort((left, right) => left.at - right.at)
    .slice(0, maximumSoundEvents)
    .map((event) => ({ ...event, duration: Math.min(event.duration, seconds - event.at) }));
  return { description, events: playable };
}
