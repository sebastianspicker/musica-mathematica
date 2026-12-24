import { describe, expect, it } from "vitest";
import { createCurriculumRegistry } from "../../curriculum/registry";
import { pitchTuningDomain } from "./index";

const { evaluatorFor, presentationFor } = createCurriculumRegistry([pitchTuningDomain]);

type Factors = Record<string, number>;
const evaluate = (id: string, factors: Factors) => evaluatorFor("pitch-tuning", id)(factors);
const value = (output: ReturnType<typeof evaluate>, id: string) => (
  output.observables.find((observable) => observable.id === id)?.value
);
const present = (id: string) => {
  const presentation = presentationFor("pitch-tuning", id);
  if (!presentation) throw new Error(`Missing presentation ${id}`);
  return presentation;
};
const ruler = (id: string, factors: Factors) => {
  const figure = present(id).figure(factors);
  if (figure.kind !== "ruler") throw new Error("Expected a ruler");
  return figure;
};

describe("ratios, logs and cents", () => {
  const evaluateRatio = (numerator: number, denominator: number, referenceHz = 220) => evaluate("ratios-logs-cents", { numerator, denominator, referenceHz });

  it("gives the fifth 701.955 cents and 330 Hz above 220 Hz", () => {
    const output = evaluateRatio(3, 2);

    expect(value(output, "cents")).toBeCloseTo(701.955, 3);
    expect(value(output, "targetFrequency")).toBeCloseTo(330, 9);
    expect(output.result).toBe("3:2 = 701.96 cents");
  });

  it.each([
    [6, 4, "3:2", "fifth, 1.96 cents above 12-EDO"],
    [5, 4, "5:4", "major third, 13.69 cents below 12-EDO"],
    [1, 1, "1:1", "unison, exactly on 12-EDO"],
    [3, 1, "3:1", "octave + fifth, 1.96 cents above 12-EDO"],
    [4, 1, "4:1", "2 octaves, exactly on 12-EDO"],
    [2, 3, "2:3", "fifth down, 1.96 cents below 12-EDO"],
  ])("names %i:%i in lowest terms and by its nearest note", (numerator, denominator, reduced, nearest) => {
    const output = evaluateRatio(numerator, denominator);

    expect(value(output, "reducedRatio")).toBe(reduced);
    expect(value(output, "nearestNote")).toBe(nearest);
  });

  it("writes a falling interval with a real minus sign", () => {
    expect(evaluateRatio(1, 2).result).toBe("1:2 = −1200.00 cents");
  });

  it("extends the ruler to whole octaves around the target", () => {
    const up = ruler("ratios-logs-cents", { numerator: 3, denominator: 1, referenceHz: 220 });
    const down = ruler("ratios-logs-cents", { numerator: 2, denominator: 3, referenceHz: 220 });

    expect([up.axis.min, up.axis.max, up.grid.positions.length]).toEqual([0, 2400, 25]);
    expect([down.axis.min, down.axis.max, down.grid.positions[0]]).toEqual([-1200, 1200, -1200]);
    expect(up.target.at).toBeCloseTo(1901.955, 3);
  });

  it("plays reference, target and both, and leaves an inaudible target silent", () => {
    const heard = present("ratios-logs-cents").sound({ numerator: 3, denominator: 2, referenceHz: 220 }, 8);
    const high = present("ratios-logs-cents").sound({ numerator: 16, denominator: 1, referenceHz: 880 }, 8);

    expect(heard.events?.slice(0, 4).map((event) => [event.at, event.frequencyHz])).toEqual([[0, 220], [1, 330], [2, 220], [2, 330]]);
    expect(new Set(high.events?.map((event) => event.frequencyHz))).toEqual(new Set([880]));
    expect(high.events === null ? "" : high.description).toContain("14080.00 Hz lies outside");
  });
});

describe("temperaments and commas", () => {
  const temper = (divisions: number, numerator: number, denominator: number) => (
    evaluate("temperaments-and-commas", { divisions, numerator, denominator, referenceHz: 220 })
  );

  // 3 x 220 = 660 against 2 x 329.628; 5 x 220 = 1100 against 4 x 277.183.
  it.each([
    [3, 2, 7, -1.955, 0.745],
    [6, 4, 7, -1.955, 0.745],
    [5, 4, 4, 13.686, 8.731],
    [2, 1, 12, 0, 0],
    [1, 1, 0, 0, 0],
  ])("finds step, error and beating of %i:%i in 12-EDO", (numerator, denominator, steps, error, beating) => {
    const output = temper(12, numerator, denominator);

    expect(value(output, "steps")).toBe(steps);
    expect(value(output, "centsError")).toBeCloseTo(error, 3);
    expect(value(output, "beating")).toBeCloseTo(beating, 3);
  });

  it("says sharp, flat or exact", () => {
    expect(temper(12, 3, 2).result).toBe("7 steps of 12-EDO, 1.96 cents flat of 3:2");
    expect(temper(12, 5, 4).result).toBe("4 steps of 12-EDO, 13.69 cents sharp of 5:4");
    expect(temper(12, 2, 1).result).toBe("12 steps of 12-EDO, exactly 2:1");
    expect(temper(12, 1, 2).result).toBe("−12 steps of 12-EDO, exactly 1:2");
  });

  it.each([
    [12, "12 fifths make exactly 7 octaves"],
    [19, "12 fifths fall 63.16 cents short of 7 octaves"],
    [31, "12 fifths fall 38.71 cents short of 7 octaves"],
    [53, "12 fifths pass 7 octaves by 22.64 cents"],
  ])("closes the cycle of fifths in %i-EDO", (divisions, closure) => {
    expect(value(temper(divisions, 3, 2), "commaClosure")).toBe(closure);
  });

  it("draws the target beside its nearest step and keeps both in the enlarged window", () => {
    const fifth = ruler("temperaments-and-commas", { divisions: 19, numerator: 3, denominator: 2, referenceHz: 220 });
    expect(fifth.target.at).toBeCloseTo(701.955, 3);
    expect(fifth.nearest?.at).toBeCloseTo((11 * 1200) / 19, 9);
    expect(fifth.grid.positions).toHaveLength(20);
    expect(fifth.zoom).toBe(60);

    // 7:5 is 582.5 cents, and 5-EDO offers 480 or 720.
    expect(ruler("temperaments-and-commas", { divisions: 5, numerator: 7, denominator: 5, referenceHz: 220 }).zoom).toBe(120);
  });

  it("plays the shared partials: together in the pure interval, apart by the beat rate in the tempered one", () => {
    const events = present("temperaments-and-commas").sound({ divisions: 12, numerator: 3, denominator: 2, referenceHz: 220 }, 8).events ?? [];
    const near660 = (at: number) => events.filter((event) => event.at === at && Math.abs(event.frequencyHz - 660) < 5).map((event) => event.frequencyHz);

    expect(near660(0)).toEqual([660, 660]);
    expect(near660(4)[0] - near660(4)[1]).toBeCloseTo(0.745, 3);
    expect(events).toHaveLength(12);
  });

  it("asks to listen for beats only where one can hear them", () => {
    const text = (divisions: number, numerator: number, denominator: number, referenceHz: number) => {
      const sound = present("temperaments-and-commas").sound({ divisions, numerator, denominator, referenceHz }, 8);
      return sound.events ? sound.description : sound.reason;
    };
    expect(text(12, 5, 4, 220)).toContain("Listen for 8.73 beats per second");
    expect(text(53, 3, 2, 220)).toContain("too slow to hear: one beat takes");
    expect(text(5, 5, 4, 220)).toContain("sounds rough: 61.2 beats per second");
  });

  it("says when the beating partials are too high to be played", () => {
    const sound = present("temperaments-and-commas").sound({ divisions: 12, numerator: 9, denominator: 8, referenceHz: 220 }, 8);
    expect(sound.events === null ? "" : sound.description).toContain("(9 and 8) are higher than the 6");
  });
});

describe("timbre and consonance", () => {
  const meet = (intervalCents: number, partialCount = 8, rolloff = 1) => evaluate("timbre-changes-consonance", { intervalCents, partialCount, rolloff });
  const number = (output: ReturnType<typeof evaluate>, id: string) => Number(value(output, id));

  it("measures coincidence against the unison", () => {
    expect(value(meet(0), "coincidence")).toBeCloseTo(100, 9);
    // Octave with two partials: only 2 x 1 meets, 0.5 of 1 + 0.25.
    expect(value(meet(1200, 2), "coincidence")).toBeCloseTo(40, 6);
    // Fifth with three partials: only 3 x 2 meets, 1.955 cents apart: exp(-0.017) / 6 of 1 + 1/4 + 1/9.
    expect(value(meet(700, 3), "coincidence")).toBeCloseTo((100 * Math.exp(-((1.955 / 15) ** 2)) / 6) / (49 / 36), 4);
  });

  it("no longer gives a tempered major third the coincidence of a tritone", () => {
    expect(number(meet(400), "coincidence")).toBeGreaterThan(1);
    expect(number(meet(385), "coincidence")).toBeGreaterThan(number(meet(400), "coincidence"));
  });

  it("follows Sethares' curve for two pure tones 100 cents apart at 220 Hz", () => {
    // d = 13.082 Hz, x = 0.24 x 13.082 / (0.021 x 220 + 19) = 0.13292.
    expect(value(meet(100, 1), "roughness")).toBeCloseTo(Math.exp(-0.46523) - Math.exp(-0.7643), 3);
    expect(value(meet(0, 1), "roughness")).toBe(0);
  });

  it("weights each pair by the weaker partial", () => {
    // Octave, two partials with amplitudes 1 and 1/4: 220-440, 220-880 and 440-880 count 1, 1/4, 1/4; 440-440 counts 0.
    const rough = (d: number, f: number) => {
      const x = (0.24 * d) / (0.021 * f + 19);
      return Math.exp(-3.5 * x) - Math.exp(-5.75 * x);
    };
    expect(value(meet(1200, 2, 2), "roughness")).toBeCloseTo(rough(220, 220) + rough(660, 220) / 4 + rough(440, 440) / 4, 9);
  });

  it("finds a semitone rougher than a fifth and a fifth rougher than an octave", () => {
    expect(number(meet(100), "roughness")).toBeGreaterThan(number(meet(700), "roughness"));
    expect(number(meet(700), "roughness")).toBeGreaterThan(number(meet(1200), "roughness"));
  });

  it("draws and plays the same partials", () => {
    const factors = { intervalCents: 1200, partialCount: 3, rolloff: 1 };
    const figure = present("timbre-changes-consonance").figure(factors);
    if (figure.kind !== "stems") throw new Error("Expected stems");
    const drawn = figure.series.flatMap((series) => series.stems.map((stem) => stem.x));

    expect(drawn).toEqual([220, 440, 660, 440, 880, 1320]);
    expect(figure.series[1].stems.map((stem) => stem.y)).toEqual([1, 1 / 2, 1 / 3]);
    const events = present("timbre-changes-consonance").sound(factors, 8).events ?? [];
    expect(events.filter((event) => event.at === 0).map((event) => event.frequencyHz)).toEqual(drawn);
  });
});
