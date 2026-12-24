/** Plays sound events through Web Audio. */
import type { SoundEvent } from "../../curriculum/presentation";
import { oscillatorLead, rampSeconds } from "./soundPlan";

/** Peak level at full volume, about 10 dB below the point where a device clips. */
const ceiling = 0.3;
const fadeSeconds = 0.01;

export type SoundRun = Readonly<{ play: (event: SoundEvent, when: number) => void; close: () => void }>;
export type SoundOutput = Readonly<{
  /** Creates or resumes the device. Browsers allow that only during a click; it rejects when there is no sound. */
  unlock: () => Promise<void>;
  /** The device's own clock, in seconds. */
  now: () => number;
  /** Seconds between the clock and what reaches the ear. */
  delay: () => number;
  open: (scale: number) => SoundRun;
  setVolume: (volume: number) => void;
  dispose: () => void;
}>;

export function createSoundOutput(createContext: () => AudioContext = () => new AudioContext()): SoundOutput {
  let context: AudioContext | null = null;
  let master: GainNode | null = null;
  let volume = 0.5;

  function open(scale: number): SoundRun {
    if (!context || !master) throw new Error("The sound device is not open.");
    const device = context;
    const bus = device.createGain();
    bus.gain.value = scale;
    bus.connect(master);
    return {
      play: (event, when) => { playEvent(device, bus, event, when); },
      close: () => {
        bus.gain.setValueAtTime(scale, device.currentTime);
        bus.gain.linearRampToValueAtTime(0, device.currentTime + fadeSeconds);
        setTimeout(() => { bus.disconnect(); }, 100);
      },
    };
  }

  return {
    unlock: async () => {
      if (!context || context.state === "closed") {
        context = createContext();
        master = context.createGain();
        master.gain.value = ceiling * volume;
        master.connect(context.destination);
      }
      if (context.state !== "running") await context.resume();
    },
    now: () => context?.currentTime ?? 0,
    delay: () => (context && Number.isFinite(context.outputLatency) ? context.outputLatency : 0),
    open,
    setVolume: (next) => {
      volume = next;
      if (context && master) master.gain.setTargetAtTime(ceiling * volume, context.currentTime, fadeSeconds);
    },
    dispose: () => {
      const closing = context;
      context = null;
      master = null;
      // Closing at once would cut off the fade of a sounding note with a click.
      if (closing && closing.state !== "closed") setTimeout(() => { void closing.close().catch(() => undefined); }, 100);
    },
  };
}

function playEvent(device: AudioContext, bus: GainNode, event: SoundEvent, when: number): void {
  const oscillator = device.createOscillator();
  const envelope = device.createGain();
  const end = when + event.duration;
  oscillator.frequency.value = event.frequencyHz;
  envelope.gain.setValueAtTime(0, 0);
  if (event.shape === "grain") {
    envelope.gain.setValueCurveAtTime(raisedCosine.map((level) => level * event.gain), when, event.duration);
  } else {
    const ramp = rampSeconds(event);
    envelope.gain.setValueAtTime(0, when);
    envelope.gain.linearRampToValueAtTime(event.gain, when + ramp);
    envelope.gain.setValueAtTime(event.gain, end - ramp);
    envelope.gain.linearRampToValueAtTime(0, end);
  }
  oscillator.connect(envelope).connect(bus);
  oscillator.start(Math.max(0, when - oscillatorLead(event)));
  oscillator.stop(end);
  oscillator.onended = () => { envelope.disconnect(); };
}

const raisedCosine = Float32Array.from({ length: 33 }, (_, index) => Math.sin((Math.PI * index) / 32) ** 2);
