/** The analysis against generated signals whose answers are known, through the real FFT. */
import { describe, expect, it } from "vitest";
import { analyzeAudioSelection, analyzeOnsetSeries } from "./analysis";
import { analyzeLevel, chromaFromSpectrum, estimatePitchYin, noteChromaFromSpectrum, periodicity, spectralCentroidHz } from "./features";
import { analyzeSpectrumWithFftJs } from "./fftJsAdapter";
import { detectOnsets, onsetChange, type OnsetSeries } from "./flux";
import { rankChordHypotheses } from "./hypotheses";
import { clicks, joined, mix, noise, partials, signalRateHz, sine } from "./signals.test-helper";

/** The onset part of the analysis alone: a full analysis of every tempo would take minutes. */
function onsetSeries(samples: Float32Array, frameSize: 2048 | 4096 = 2048): OnsetSeries {
  const magnitudes: Float64Array[] = [];
  const hopSize = frameSize / 2;
  for (let start = 0; start + frameSize <= samples.length; start += hopSize) {
    magnitudes.push(analyzeSpectrumWithFftJs(samples.subarray(start, start + frameSize), signalRateHz).magnitudes);
  }
  const changes = magnitudes.map((current, index) => index === 0
    ? { strength: 0, ratio: 0, accent: 0 }
    : onsetChange(current, magnitudes[index - 1], magnitudes[index - 2]));
  return {
    sampleRateHz: signalRateHz,
    frameSize,
    hopSize,
    strength: changes.map(({ strength }) => strength),
    ratio: changes.map(({ ratio }) => ratio),
    accent: changes.map(({ accent }) => accent),
  };
}

const semitones = (fromHz: number, count: number): number[] => Array.from({ length: count }, (_, step) => fromHz * 2 ** (step / 12));
const centsBetween = (left: number, right: number): number => Math.abs(1200 * Math.log2(left / right));

describe("onsets", { timeout: 20_000 }, () => {
  const accentedClicks = clicks(120, 10, { accent: 2.5 });

  it.each([
    ["silence", accentedClicks],
    ["faint hiss", mix(accentedClicks, noise(10, 0.0005))],
  ])("counts 19 clicks over %s and fewer with a stricter threshold", (_, samples) => {
    const series = onsetSeries(samples);
    // Every fourth click is 2.5 times as strong, so the others have an accent of 0.4.
    expect([0.05, 0.35, 0.5, 0.95].map((threshold) => detectOnsets(series, threshold).length)).toEqual([19, 19, 5, 5]);
  });

  it.each([
    ["a steady tone", sine(440, 10)],
    ["white noise", noise(10, 0.3)],
  ])("finds none in %s", (_, samples) => {
    const series = onsetSeries(samples);
    for (const threshold of [0.05, 0.35, 0.95]) expect(detectOnsets(series, threshold)).toEqual([]);
  });

  it("counts equal clicks alike at every threshold, wherever they fall in a frame", () => {
    for (const bpm of [80, 120, 133]) {
      const series = onsetSeries(clicks(bpm, 10));
      const all = Math.ceil(10 * bpm / 60) - 1;
      expect([0.05, 0.35, 0.6, 0.8, 0.95].map((threshold) => detectOnsets(series, threshold).length), `${bpm} BPM`).toEqual([all, all, all, all, all]);
    }
  });

  const held = (hz: number, start: number, seconds: number, decay: number): Float32Array => partials([1, 0.5, 0.33, 0.25, 0.2, 0.17], hz, seconds, 0.1)
    .map((_, sample, all) => sample < start * signalRateHz ? 0 : all[sample - Math.round(start * signalRateHz)] * Math.min(1, (sample / signalRateHz - start) / 0.005) * Math.exp(-(sample / signalRateHz - start) / decay));

  it("finds notes that enter while others ring on", () => {
    const arpeggio = mix(...[261.63, 329.63, 392, 523.25].map((hz, index) => held(hz, 0.5 + 0.8 * index, 5, 4)));
    expect(detectOnsets(onsetSeries(arpeggio), 0.35)).toHaveLength(4);
    const melody = [523.25, 587.33, 659.26, 698.46, 783.99, 698.46, 659.26, 587.33, 523.25, 493.88].map((hz, index) => held(hz, 0.5 + 0.6 * index, 7, 0.5));
    expect(detectOnsets(onsetSeries(mix(partials([1, 0.5, 0.33, 0.25], 65.41, 7, 0.1), ...melody)), 0.35)).toHaveLength(10);
  });

  it.each([
    ["vibrato", (time: number) => Math.sin(2 * Math.PI * 440 * time + 3 * Math.sin(2 * Math.PI * 6 * time))],
    ["tremolo", (time: number) => (1 + 0.4 * Math.sin(2 * Math.PI * 5 * time)) * Math.sin(2 * Math.PI * 330 * time)],
    ["two tones that beat", (time: number) => Math.sin(2 * Math.PI * 440 * time) + 0.6 * Math.sin(2 * Math.PI * 443 * time)],
  ])("finds none in %s", (_, wave) => {
    expect(detectOnsets(onsetSeries(Float32Array.from({ length: 6 * signalRateHz }, (__, sample) => 0.2 * wave(sample / signalRateHz))), 0.05)).toEqual([]);
  });

  it("finds each of the 19 notes that begin after the first", () => {
    const scale = [0, 2, 4, 5, 7, 9, 11, 12];
    const melody = joined(...Array.from({ length: 20 }, (_, note) => (
      partials([1, 0.5, 0.33, 0.25], 261.63 * 2 ** (scale[note % 8] / 12), 0.5, 0.2)
        .map((value, index) => value * Math.min(1, index / 200) * Math.exp(-index / 12_000))
    )));
    expect(detectOnsets(onsetSeries(melody), 0.35)).toHaveLength(19);
  });

  it.each([[2048, 0.015], [4096, 0.03]] as const)("places a click at 0.5 s correctly with %i samples", (frameSize, tolerance) => {
    const samples = new Float32Array(signalRateHz);
    samples[signalRateHz / 2] = 0.5;
    const [onset, ...others] = detectOnsets(onsetSeries(samples, frameSize));
    expect(others).toEqual([]);
    expect(Math.abs(onset - 0.5)).toBeLessThan(tolerance);
  });
});

describe("tempo and metre", { timeout: 20_000 }, () => {
  it.each([2048, 4096] as const)("finds 60 to 164 BPM within 1% with %i samples", (frameSize) => {
    for (let bpm = 60; bpm <= 164; bpm += 13) {
      const [first] = analyzeOnsetSeries(onsetSeries(clicks(bpm, 10), frameSize)).tempoHypotheses;
      expect(Math.abs(first.bpm / bpm - 1), `${bpm} BPM`).toBeLessThan(0.01);
    }
  });

  it.each([
    ["a steady tone", partials([1, 0.5, 0.33, 0.25], 196, 5)],
    ["white noise", noise(8, 0.3)],
    ["two clicks", clicks(60, 3)],
    ["a tone that fades into hum", mix(sine(440, 2).map((value, index, all) => value * (1 - index / all.length)), sine(100, 8, 0.004))],
  ])("offers neither tempo nor metre for %s", (_, samples) => {
    expect(analyzeOnsetSeries(onsetSeries(samples))).toMatchObject({ tempoHypotheses: [], meterHypotheses: [] });
  });

  it("offers a fast tempo second, after its half", () => {
    const [first, second] = analyzeOnsetSeries(onsetSeries(clicks(184, 10))).tempoHypotheses;
    expect(Math.abs(first.bpm / 92 - 1)).toBeLessThan(0.01);
    expect(Math.abs(second.bpm / 184 - 1)).toBeLessThan(0.01);
  });

  it.each([
    [2, 100, 0], [2, 100, 1], [3, 80, 0], [3, 120, 0], [3, 120, 2], [3, 140, 1],
    [4, 80, 0], [4, 100, 0], [4, 110, 1], [4, 120, 0], [4, 120, 1], [4, 140, 3],
  ])("finds bars of %i at %i BPM with a pickup of %i beats", (beatsPerBar, bpm, pickup) => {
    const samples = clicks(bpm, 12, { accent: 2.5, accentEvery: beatsPerBar, pickup });
    expect(analyzeOnsetSeries(onsetSeries(samples)).meterHypotheses[0]?.beatsPerBar).toBe(beatsPerBar);
  });

  it("offers no metre for clicks without accents", () => {
    for (const bpm of [60, 84, 100, 120, 136, 164, 188]) {
      expect(analyzeOnsetSeries(onsetSeries(clicks(bpm, 10))).meterHypotheses, `${bpm} BPM`).toEqual([]);
    }
  });

  it("ranks only the bar lengths of the chosen family", () => {
    const series = onsetSeries(clicks(120, 12, { accent: 2.5, accentEvery: 3 }));
    expect(analyzeOnsetSeries(series, { meterCandidates: [3, 6] }).meterHypotheses[0].beatsPerBar).toBe(3);
    expect(analyzeOnsetSeries(series, { meterCandidates: [2, 4] }).meterHypotheses.map(({ beatsPerBar }) => beatsPerBar)).not.toContain(3);
  });
});

describe("pitch and periodicity", () => {
  it.each([
    ["sine", [1]],
    ["saw-like", Array.from({ length: 10 }, (_, index) => 1 / (index + 1))],
    ["odd partials", [1, 0, 0.33, 0, 0.2, 0, 0.14]],
    ["strong second partial", [0.5, 1, 0.3]],
    ["missing fundamental", [0, 1, 0.8, 0.6, 0.4]],
  ])("finds every semitone from 55 to 2,349 Hz in a %s tone within 20 cents", (_, weights) => {
    const wrong = semitones(55, 66).filter((hz) => {
      const { frequencyHz } = estimatePitchYin(partials(weights, hz, 2048 / signalRateHz), signalRateHz);
      return frequencyHz === null || centsBetween(frequencyHz, hz) > 20;
    });
    expect(wrong).toEqual([]);
  });

  it("is right at both ends of its range and silent beyond them", () => {
    const pitchAt = (hz: number, rate = signalRateHz) => estimatePitchYin(sine(hz, 2048 / rate, 0.5, rate), rate).frequencyHz;
    for (const hz of [51, 55, 3_000, 3_700, 3_900, 3_951]) expect(centsBetween(pitchAt(hz) ?? 1, hz), `${hz} Hz`).toBeLessThan(20);
    expect(centsBetween(pitchAt(3_900, 48_000) ?? 1, 3_900)).toBeLessThan(20);
    for (const hz of [46, 48, 4_200, 5_000, 6_000, 7_900, 9_000]) expect(pitchAt(hz), `${hz} Hz`).toBeNull();
  });

  it("works at a low sample rate", () => {
    expect(estimatePitchYin(sine(440, 0.25, 0.5, 8_000), 8_000).frequencyHz).toBeCloseTo(440, -1);
  });

  it.each([82.4, 110, 146.8, 220, 440, 880])("reports a periodicity near 1 for a sine at %d Hz", (hz) => {
    const samples = sine(hz, 2048 / signalRateHz);
    expect(periodicity(samples, estimatePitchYin(samples, signalRateHz).periodSamples)).toBeGreaterThan(0.95);
  });

  it("reports neither pitch nor periodicity for white noise", () => {
    const samples = noise(2048 / signalRateHz, 0.3);
    const pitch = estimatePitchYin(samples, signalRateHz);
    expect(pitch.frequencyHz).toBeNull();
    expect(periodicity(samples, pitch.periodSamples)).toBeNull();
  });
});

describe("chords", () => {
  const triad = (root: number, third: number, octaveHz: number, seconds: number): Float32Array => mix(
    ...[0, third, 7].map((interval) => partials([1, 0.5, 0.33, 0.25, 0.2, 0.17], octaveHz * 2 ** ((root + interval) / 12), seconds, 0.1)),
  );

  it.each([["C2", 65.41], ["C3", 130.81], ["C4", 261.63], ["C5", 523.25]])("names all 24 major and minor triads from %s", (_, octaveHz) => {
    for (let root = 0; root < 12; root += 1) {
      for (const [quality, third] of [["major", 4], ["minor", 3]] as const) {
        const spectrum = analyzeSpectrumWithFftJs(triad(root, third, octaveHz, 8192 / signalRateHz), signalRateHz);
        expect(rankChordHypotheses(chromaFromSpectrum(spectrum), noteChromaFromSpectrum(spectrum))[0], `${root} ${quality}`).toMatchObject({ rootPitchClass: root, quality });
      }
    }
  });

  it.each([2048, 4096] as const)("names a low chord whatever the frame size (%i samples)", (frameSize) => {
    const { chordHypotheses } = analyzeAudioSelection(triad(0, 4, 65.41, 0.4), signalRateHz, analyzeSpectrumWithFftJs, frameSize);
    expect(chordHypotheses[0].label).toBe("C major");
  });

  it("reports the template match itself", () => {
    const ideal = [1, 0, 0, 0, 0.8, 0, 0, 0.7, 0, 0, 0, 0];
    expect(rankChordHypotheses(ideal)[0]).toMatchObject({ label: "C major" });
    expect(rankChordHypotheses(ideal)[0].confidence).toBeGreaterThan(0.95);
  });

  it("finds no chord in a single note or in audio shorter than one chord frame", () => {
    const note = analyzeAudioSelection(partials([1, 0.5], 261.63, 0.4), signalRateHz, analyzeSpectrumWithFftJs);
    expect(note.chordHypotheses.map(({ label }) => label)).toEqual(["No chord"]);
    expect(analyzeAudioSelection(triad(0, 4, 261.63, 0.15), signalRateHz, analyzeSpectrumWithFftJs).chordHypotheses).toEqual([]);
  });

  it.each([
    ["a bright note", [0], [1, 1, 1, 1, 1, 1]], ["C and E", [0, 4], [1, 0.5, 0.33, 0.25, 0.2, 0.17]], ["C and E flat", [0, 3], [1, 0.5, 0.33, 0.25, 0.2, 0.17]],
    ["C and G", [0, 7], [1, 0.5, 0.33, 0.25, 0.2, 0.17]], ["C and C sharp", [0, 1], [1, 0.5, 0.33, 0.25, 0.2, 0.17]],
  ])("finds no chord in %s, whose overtones would complete one", (_, intervals, weights) => {
    const samples = mix(...intervals.map((interval) => partials(weights, 261.63 * 2 ** (interval / 12), 0.5, 0.1)));
    expect(analyzeAudioSelection(samples, signalRateHz, analyzeSpectrumWithFftJs).chordHypotheses.map(({ label }) => label)).toEqual(["No chord"]);
  });

  it("names a wide chord whose upper notes lie near overtones of the bass", () => {
    const samples = mix(...[130.81, 392, 659.26].map((hz) => partials([1, 0.5, 0.33, 0.25], hz, 0.5, 0.1)));
    expect(analyzeAudioSelection(samples, signalRateHz, analyzeSpectrumWithFftJs).chordHypotheses[0].label).toBe("C major");
  });

  it("keeps the chord when quiet noise goes on after it", () => {
    const { chordHypotheses, means } = analyzeAudioSelection(joined(triad(0, 4, 261.63, 1), noise(4, 0.003)), signalRateHz, analyzeSpectrumWithFftJs);
    expect(chordHypotheses[0].label).toBe("C major");
    expect(means.levelDbfs).not.toBeNull();
  });

  it("reads the pitch of a note, not of the hum after it", () => {
    const { means } = analyzeAudioSelection(joined(sine(440, 1), sine(100, 3, 0.004)), signalRateHz, analyzeSpectrumWithFftJs);
    expect(centsBetween(means.pitchHz!, 440)).toBeLessThan(5);
  });
});

describe("silence and summaries", () => {
  const analyze = (samples: Float32Array) => analyzeAudioSelection(samples, signalRateHz, analyzeSpectrumWithFftJs);

  it.each([
    ["silence after a fade", 0.05, new Float32Array(2 * signalRateHz), 0.01],
    ["faint hiss after a cut", 0, noise(2, 0.0002), 0.02],
  ])("describes a tone alike with %s added", (_, fadeSeconds, after, tolerance) => {
    const fade = Math.max(1, fadeSeconds * signalRateHz);
    const tone = sine(440, 2).map((value, index, all) => value * Math.min(1, (all.length - index) / fade));
    const alone = analyze(tone);
    const longer = analyze(joined(tone, after));
    expect(longer.frameCount).toBeGreaterThan(alone.frameCount + 80);
    expect(longer.means.pitchHz).toBeCloseTo(alone.means.pitchHz!, 0);
    expect(Math.abs(longer.means.spectralCentroidHz! / alone.means.spectralCentroidHz! - 1)).toBeLessThan(tolerance);
    expect(Math.abs(longer.means.levelDbfs! - alone.means.levelDbfs!)).toBeLessThan(0.25);
  });

  it("reports no pitch and no chord for hum below the silence limit", () => {
    const hum = sine(100, 0.4, 0.0001);
    expect(analyzeLevel(hum).silent).toBe(true);
    const summary = analyze(hum);
    expect(summary.means).toEqual({ levelDbfs: null, spectralCentroidHz: null, spectralFlatness: null, spectralRolloffHz: null, periodicity: null, pitchHz: null });
    expect(summary.chordHypotheses).toEqual([]);
    expect(summary.soundingFrameCount).toBe(0);
  });

  it("keeps the centroid of a fading tone when audible hiss follows it", () => {
    const tone = sine(440, 2).map((value, index, all) => value * Math.min(1, (all.length - index) / (0.05 * signalRateHz)));
    const alone = analyze(tone).means.spectralCentroidHz!;
    expect(Math.abs(analyze(joined(tone, noise(2, 0.0025))).means.spectralCentroidHz! / alone - 1)).toBeLessThan(0.05);
  });

  it("reads the timbre of a plucked note, not of the hiss around it", () => {
    const pluck = Float32Array.from({ length: 2 * signalRateHz }, (_, sample) => {
      const time = sample / signalRateHz - 0.5;
      return time < 0 ? 0 : 0.5 * Math.exp(-4 * time) * (Math.sin(2 * Math.PI * 330 * time) + 0.5 * Math.exp(-6 * time) * Math.sin(2 * Math.PI * 1980 * time));
    });
    const { brightestAtSeconds, means } = analyze(mix(pluck, noise(2, 0.0018)));
    expect(brightestAtSeconds).toBeGreaterThan(0.45);
    expect(brightestAtSeconds).toBeLessThan(0.7);
    expect(means.spectralCentroidHz).toBeLessThan(1000);
  });

  it("follows a rising sweep with its centroid", () => {
    const sweep = Float32Array.from({ length: signalRateHz }, (_, sample) => {
      const time = sample / signalRateHz;
      return 0.5 * Math.sin(2 * Math.PI * (300 * time + 1000 * time * time));
    });
    const { brightestAtSeconds, centroidRangeHz, centroidSeries } = analyze(sweep);
    const values = centroidSeries.map(({ value }) => value);
    expect(values).toEqual([...values].sort((left, right) => left - right));
    expect(centroidRangeHz).toBeCloseTo(2 * 1000 * (1 - 2048 / signalRateHz), -2);
    expect(brightestAtSeconds).toBeGreaterThan(0.9);
  });

  it("tells a tone from noise by flatness and roll-off, and counts clipped samples", () => {
    const tone = analyze(sine(440, 0.3)).means;
    const hiss = analyze(noise(0.3, 0.3)).means;
    expect(tone.spectralFlatness).toBeLessThan(0.01);
    expect(hiss.spectralFlatness).toBeGreaterThan(0.4);
    expect(Math.abs(tone.spectralRolloffHz! - 440)).toBeLessThan(signalRateHz / 2048);
    // White noise spreads its power evenly up to half the sample rate.
    expect(Math.abs(hiss.spectralRolloffHz! / (0.85 * signalRateHz / 2) - 1)).toBeLessThan(0.05);
    const half = Float32Array.from({ length: 4096 }, (_, index) => index % 2);
    expect(analyze(half).clippedSampleRatio).toBe(0.5);
  });

  it("reads the amplitude of a sine on a bin centre from the real FFT", () => {
    const hz = 100 * signalRateHz / 2048;
    const spectrum = analyzeSpectrumWithFftJs(sine(hz, 2048 / signalRateHz), signalRateHz);
    expect(spectrum.magnitudes[100]).toBeCloseTo(0.5, 3);
    expect(spectralCentroidHz(spectrum)).toBeCloseTo(hz, 0);
  });
});
