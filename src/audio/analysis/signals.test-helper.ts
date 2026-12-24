/** Generated signals with known answers, so tests never need a recording. */
export const signalRateHz = 44_100;

export function sine(frequencyHz: number, seconds: number, amplitude = 0.5, sampleRateHz = signalRateHz): Float32Array {
  return partials([1], frequencyHz, seconds, amplitude, sampleRateHz);
}

/** Sum of sines at whole multiples of the frequency, with the given relative amplitudes. */
export function partials(weights: readonly number[], frequencyHz: number, seconds: number, amplitude = 0.3, sampleRateHz = signalRateHz): Float32Array {
  const audible = weights.map((weight, index) => ({ weight, hz: frequencyHz * (index + 1) })).filter(({ hz, weight }) => weight !== 0 && hz < sampleRateHz / 2);
  return Float32Array.from({ length: Math.round(seconds * sampleRateHz) }, (_, sample) => (
    amplitude * audible.reduce((sum, { hz, weight }) => sum + weight * Math.sin(2 * Math.PI * hz * sample / sampleRateHz), 0)
  ));
}

/** Repeatable white noise. */
export function noise(seconds: number, amplitude: number): Float32Array {
  let state = 1;
  return Float32Array.from({ length: Math.round(seconds * signalRateHz) }, () => {
    state = (state * 16_807) % 2_147_483_647;
    return amplitude * (2 * state / 2_147_483_647 - 1);
  });
}

export function mix(...signals: readonly Float32Array[]): Float32Array {
  const length = Math.max(...signals.map((signal) => signal.length));
  return Float32Array.from({ length }, (_, index) => signals.reduce((sum, signal) => sum + (signal[index] ?? 0), 0));
}

export function joined(...signals: readonly Float32Array[]): Float32Array {
  return Float32Array.from(signals.flatMap((signal) => Array.from(signal)));
}

type ClickOptions = Readonly<{ accent?: number; accentEvery?: number; pickup?: number }>;

/** Clicks on every beat, from one beat after the start; `pickup` unaccented beats come before the first accent. */
export function clicks(bpm: number, seconds: number, { accent = 1, accentEvery = 4, pickup = 0 }: ClickOptions = {}): Float32Array {
  const samples = new Float32Array(Math.round(seconds * signalRateHz));
  for (let beat = 0; (beat + 1) * 60 / bpm < seconds; beat += 1) {
    const accented = (beat - pickup + accentEvery) % accentEvery === 0;
    samples[Math.round((beat + 1) * 60 / bpm * signalRateHz)] = 0.3 * (accented ? accent : 1);
  }
  return samples;
}
