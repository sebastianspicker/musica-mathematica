/** Timing and level of a lesson's score, without any audio device. */
import type { SoundEvent } from "../../curriculum/presentation";

const attackSeconds = 0.005;

/** Level of one event over its own time: a short ramp at both ends of a note, a fade over the whole length of a grain. */
export function levelAt(event: SoundEvent, elapsed: number): number {
  if (elapsed <= 0 || elapsed >= event.duration) return 0;
  if (event.shape === "grain") return event.gain * Math.sin((Math.PI * elapsed) / event.duration) ** 2;
  const ramp = rampSeconds(event);
  return event.gain * Math.min(1, elapsed / ramp, (event.duration - elapsed) / ramp);
}

export function rampSeconds(event: SoundEvent): number {
  return Math.min(attackSeconds, event.duration / 3);
}

/** One factor for the whole score, so that notes sounding together never exceed the ceiling and keep their relative levels. */
export function mixScale(events: readonly SoundEvent[]): number {
  const longest = events.reduce((length, event) => Math.max(length, event.duration), 0);
  let loudest = 1;
  let first = 0;
  for (const event of events) {
    const probe = event.at + (event.shape === "grain" ? event.duration / 2 : rampSeconds(event));
    while (events[first].at + longest < probe) first += 1;
    let sum = 0;
    for (let index = first; index < events.length && events[index].at < probe; index += 1) sum += levelAt(events[index], probe - events[index].at);
    loudest = Math.max(loudest, sum);
  }
  return 1 / loudest;
}

/** What is already sounding at a position, cut to its remaining length. Grains are too short to be missed. */
export function heldAt(events: readonly SoundEvent[], position: number): readonly SoundEvent[] {
  return events
    .filter((event) => event.shape !== "grain" && event.at < position && event.at + event.duration > position + 0.02)
    .map((event) => ({ ...event, at: position, duration: event.at + event.duration - position }));
}

/**
 * Seconds an oscillator starts before its event. Every oscillator begins at phase zero, so overlapping
 * grains of one pitch only add up to a steady tone when their waves line up with the score's own start.
 */
export function oscillatorLead(event: SoundEvent): number {
  return event.shape === "grain" ? ((event.at * event.frequencyHz) % 1) / event.frequencyHz : 0;
}
