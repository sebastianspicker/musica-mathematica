import { describe, expect, it } from "vitest";
import type { FactorValue } from "../../curriculum/contracts";
import { createCurriculumRegistry } from "../../curriculum/registry";
import { timbreAcousticsDomain } from "./index";
import { additivePartials, aliasFrequencyHz, fourierResolution, hannBinLevel, idealStringModes, timbreAt } from "./model";

const { evaluatorFor, presentationFor } = createCurriculumRegistry([timbreAcousticsDomain]);

type Factors = Record<string, FactorValue>;
const evaluate = (id: string, factors: Factors) => evaluatorFor("timbre-acoustics", id)(factors);
const value = (output: ReturnType<typeof evaluate>, id: string) => (
  output.observables.find((observable) => observable.id === id)?.value
);
const present = (id: string) => {
  const presentation = presentationFor("timbre-acoustics", id);
  if (!presentation) throw new Error(`Missing presentation ${id}`);
  return presentation;
};

describe("resonance, modes and partials", () => {
  const factors = { length: 0.65, waveSpeed: 143, partialCount: 3 };

  it("gives a 0.65 m string modes at 110, 220 and 330 Hz", () => {
    const modes = idealStringModes(0.65, 143, 3);
    expect(modes.map((mode) => mode.frequencyHz)).toEqual([110, 220, 330].map((frequency) => expect.closeTo(frequency, 9)));
    expect(modes[1].wavelengthMeters).toBeCloseTo(0.65, 12);

    const output = evaluate("resonance-modes-partials", factors);
    expect(value(output, "fundamental")).toBeCloseTo(110, 9);
    expect(value(output, "wavelength")).toBeCloseTo(1.3, 12);
    expect(value(output, "highestMode")).toBeCloseTo(330, 9);
  });

  it("adds the modes one after another until all sound together", () => {
    const events = present("resonance-modes-partials").sound(factors, 8).events ?? [];

    expect(events.map((event) => Math.round(event.frequencyHz))).toEqual([110, 220, 330]);
    expect(events.map((event) => event.at)).toEqual([0, 0.75, 1.5]);
    for (const event of events) expect(event.at + event.duration).toBe(8);
    expect(events[0].gain / events[2].gain).toBeCloseTo(3, 9);
  });

  it("leaves out modes that cannot be played, and says so", () => {
    const low = present("resonance-modes-partials").sound({ length: 2, waveSpeed: 40, partialCount: 4 }, 8);
    expect(low.events?.map((event) => event.frequencyHz)).toEqual([30, 40]);
    expect(low.events === null ? "" : low.description).toContain("2 of 4");
    expect(present("resonance-modes-partials").sound({ length: 2, waveSpeed: 40, partialCount: 2 }, 8).events).toBeNull();
  });
});

describe("Fourier, windows and aliasing", () => {
  const sample = (frequencyHz: number, sampleRateHz: string, frameSize = "2048") => (
    evaluate("fourier-windows-aliasing", { frequencyHz, sampleRateHz, frameSize })
  );

  it.each([
    [15000, 48000, 15000], [15000, 22050, 7050], [30000, 48000, 18000], [30000, 22050, 7950], [24000, 48000, 24000], [48000, 48000, 0],
  ])("folds %i Hz sampled at %i Hz to %i Hz", (frequency, sampleRate, alias) => {
    expect(aliasFrequencyHz(frequency, sampleRate)).toBe(alias);
  });

  it("derives bins and frame length from the sample rate", () => {
    expect(fourierResolution(48000, 2048).binWidthHz).toBe(23.4375);
    const output = sample(15000, "22050", "4096");
    expect(value(output, "binSpacing")).toBeCloseTo(5.3833, 4);
    expect(value(output, "frameDuration")).toBeCloseTo(185.76, 2);
    expect(value(output, "nyquist")).toBe(11025);
    expect(value(output, "aliased")).toBe("yes, 15,000 Hz appears at 7050 Hz");
    expect(value(sample(15000, "48000"), "aliased")).toBe("no, it keeps its frequency");
  });

  it("follows the Hann window between the bins", () => {
    // Halfway between bins: sin(pi/2) / (pi/2 x 3/4) = 0.8488; at 1.5 bins: 1 / (1.5 pi x 1.25) = 0.1698.
    expect(hannBinLevel(0.5)).toBeCloseTo(0.8488, 4);
    expect(hannBinLevel(-1.5)).toBeCloseTo(0.1698, 4);
    // 15000 Hz is bin 640 exactly.
    const levels = sample(15000, "48000").trace.filter((point) => point.y !== 0);
    expect(levels.map((point) => [point.x, point.y])).toEqual([[14976.5625, 0.5], [15000, 1], [15023.4375, 0.5]]);
  });

  it("centres the drawn bins on the represented tone and marks the input", () => {
    const figure = present("fourier-windows-aliasing").figure({ frequencyHz: 15000, sampleRateHz: "22050", frameSize: "2048" });
    if (figure.kind !== "stems") throw new Error("Expected stems");
    const peak = figure.series[0].stems.reduce((best, stem) => (stem.y > best.y ? stem : best));

    expect(Math.abs(peak.x - 7050)).toBeLessThan(22050 / 2048 / 2);
    expect(figure.markers).toEqual([{ at: 11025, label: "Nyquist" }, { at: 15000, label: "Input" }]);
  });

  it("plays what is audible and explains silence", () => {
    const play = (frequencyHz: number, sampleRateHz: string) => (
      present("fourier-windows-aliasing").sound({ frequencyHz, sampleRateHz, frameSize: "2048" }, 8)
    );
    expect(play(12000, "22050").events?.map((event) => [event.at, event.frequencyHz])).toEqual([[0, 12000], [2, 10050], [4, 12000], [6, 10050]]);
    expect(play(15000, "22050").events?.map((event) => [event.at, event.frequencyHz])).toEqual([[2, 7050], [6, 7050]]);
    expect(play(15000, "48000").events).toBeNull();
  });
});

describe("time-varying timbre", () => {
  const defaults = { attackMs: 80, decayMs: 900, modulationHz: 2, modulationDepth: 0.45 };
  const change = (factors: Factors) => evaluate("time-varying-timbre", { ...defaults, ...factors });
  const centroidOf = (exponent: number) => additivePartials(150, 12, exponent)
    .reduce((sum, partial) => sum + partial.frequencyHz * partial.amplitude, 0);

  it("weights the centroid by amplitude", () => {
    // 100 and 200 Hz with 1 and 1/2: (100 + 100) / 1.5.
    expect(additivePartials(100, 2, 1).reduce((sum, partial) => sum + partial.frequencyHz * partial.amplitude, 0)).toBeCloseTo(133.333, 3);
  });

  it("makes quiet moments darker and modulated ones brighter", () => {
    const tone = { fundamentalHz: 150, partialCount: 12, attackSeconds: 0.25, decaySeconds: 1, brightnessModulationHz: 1, brightnessModulationDepth: 0.4 };

    // Start: silent, no modulation: 1.25 + 1. End of attack: full level, sine 1: 1.25 x 0.6.
    expect(timbreAt(tone, 0).rolloffExponent).toBeCloseTo(2.25, 12);
    expect(timbreAt(tone, 0.25).rolloffExponent).toBeCloseTo(0.75, 12);
    // At 0.75 s the level is 0.5 and the sine -1: 1.25 x 1.4 + 0.5.
    expect(timbreAt(tone, 0.75).rolloffExponent).toBeCloseTo(2.25, 12);
    expect(timbreAt(tone, 0.25).spectralCentroidHz).toBeCloseTo(centroidOf(0.75), 9);
  });

  it("is brightest at the end of the attack without modulation", () => {
    for (const attackMs of [5, 80, 1000]) expect(value(change({ attackMs, modulationDepth: 0 }), "brightestAt")).toBe(attackMs / 1000);
    const output = change({ modulationDepth: 0 });
    expect(value(output, "centroidRange")).toBe(`${centroidOf(2.25).toFixed(0)} to ${centroidOf(1.25).toFixed(0)}`);
  });

  it("lets attack, rate and depth each move a reading", () => {
    expect(value(change({ attackMs: 400 }), "brightestAt")).not.toBe(value(change({}), "brightestAt"));
    expect(value(change({ modulationDepth: 0.9 }), "centroidRange")).not.toBe(value(change({}), "centroidRange"));
    expect(value(change({}), "brightnessCycles")).toBeCloseTo(1.96, 9);
    expect(value(change({ modulationHz: 12 }), "brightnessCycles")).toBeCloseTo(11.76, 9);
  });

  it("plays the drawn tone in overlapping grains and loops both together", () => {
    const figure = present("time-varying-timbre").figure(defaults);
    if (figure.kind !== "curve") throw new Error("Expected a curve");
    expect(figure.timing?.loop).toBeCloseTo(0.98, 12);
    expect(figure.x.max).toBe(figure.timing?.loop);

    const events = present("time-varying-timbre").sound(defaults, 8).events ?? [];
    expect(events).toHaveLength(199 * 6);
    expect(events.slice(0, 6).map((event) => event.frequencyHz)).toEqual([150, 300, 450, 600, 750, 900]);
    // The grain centred on the end of the attack is louder than those centred at 0.04 s and 0.96 s.
    const fundamental = events.filter((event) => event.frequencyHz === 150);
    expect(fundamental[1].at + fundamental[1].duration / 2).toBeCloseTo(0.08, 12);
    expect(fundamental[1].gain).toBeGreaterThan(fundamental[0].gain);
    expect(fundamental[23].gain).toBeLessThan(0.1 * fundamental[1].gain);
    // Ratio of partial 2 to partial 1 is 2^-p with p = 1.25 (1 - 0.45 sin(0.32 pi)).
    expect(events[7].gain / events[6].gain).toBeCloseTo(2 ** (-1.25 * (1 - 0.45 * Math.sin(0.32 * Math.PI))), 9);
  });
});
