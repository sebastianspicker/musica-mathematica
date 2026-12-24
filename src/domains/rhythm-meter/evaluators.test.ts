import { describe, expect, it } from "vitest";
import { defaultFactorsFor, type FactorValue } from "../../curriculum/contracts";
import { createCurriculumRegistry } from "../../curriculum/registry";
import { rhythmMeterDomain } from "./index";

const { evaluatorFor, presentationFor, lessonById } = createCurriculumRegistry([rhythmMeterDomain]);

const cycles = "cycles-and-euclidean-rhythm";
const metre = "autocorrelation-spectrum-meter";
const recorded = "recorded-onset-hypotheses";

const factorsFor = (id: string, changes: Record<string, FactorValue> = {}) => {
  const lesson = lessonById("rhythm-meter", id);
  if (!lesson) throw new Error(`Missing lesson ${id}`);
  return { ...defaultFactorsFor(lesson), ...changes };
};
const reading = (id: string, observableId: string, changes: Record<string, FactorValue> = {}) => (
  evaluatorFor("rhythm-meter", id)(factorsFor(id, changes)).observables.find((observable) => observable.id === observableId)?.value
);

describe("rhythm-meter evaluators", () => {
  it("distributes 3 onsets over 8 steps as the Euclidean tresillo", () => {
    const factors = { steps: 8, pulses: 3, rotation: 0 };

    expect(reading(cycles, "pattern", factors)).toBe("1 0 0 1 0 0 1 0");
    expect(reading(cycles, "intervals", factors)).toBe("3-3-2");
    expect(reading(cycles, "onsets", factors)).toBe(3);
    expect(reading(cycles, "density", factors)).toBe(3 / 8);
  });

  it("moves onsets later under positive rotation and keeps the gaps", () => {
    const factors = { steps: 8, pulses: 3, rotation: 1 };

    expect(reading(cycles, "pattern", factors)).toBe("0 1 0 0 1 0 0 1");
    expect(reading(cycles, "intervals", factors)).toBe("3-3-2");
    expect(reading(cycles, "pattern", { ...factors, rotation: -1 })).toBe("0 0 1 0 0 1 0 1");
  });

  it("names the gaps of an empty and a single-onset cycle", () => {
    expect(reading(cycles, "intervals", { steps: 8, pulses: 0 })).toBe("none");
    expect(reading(cycles, "intervals", { steps: 8, pulses: 1 })).toBe("8");
  });

  it("reports the strongest lag with its overlap", () => {
    // Onsets 0, 3, 5, 8, 10 of 12: 0-5, 3-8, 5-10 and 10-3 are five steps apart, 8-1 is not.
    expect(reading(metre, "strongestLag")).toBe("5 steps (4 of 5 onsets line up)");
    expect(reading(metre, "strongestLag", { pulses: 4 })).toBe("3 steps (4 of 4 onsets line up)");
    expect(reading(metre, "strongestLag", { pulses: 1 })).toBe("none");
    expect(reading(metre, "strongestLag", { pulses: 12 })).toBe("none");
  });

  it("joins tied metres and names none when no metre beats chance", () => {
    expect(reading(metre, "topMeter")).toBe("3 beats of 4 steps or 6 beats of 2 steps");
    expect(reading(metre, "ranking")).toBe("3 beats of 4 steps: 0.20 · 6 beats of 2 steps: 0.20 · 4 beats of 3 steps: 0.10 · 2 beats of 6 steps: 0.04");
    expect(reading(metre, "topMeter", { pulses: 4 })).toBe("4 beats of 3 steps");
    expect(reading(metre, "topMeter", { pulses: 1, rotation: 1 })).toBe("none above chance");
    expect(reading(metre, "ranking", { steps: 11 })).toBe("none, 11 steps do not split into 2 to 7 equal beats of at least two steps");
  });

  it("reports the same strongest component for every rotation and none for a flat spectrum", () => {
    for (let rotation = -12; rotation <= 12; rotation += 1) {
      expect(reading(metre, "spectralBin", { rotation })).toBe("5 cycles per pattern");
    }
    for (const pulses of [1, 11, 12]) expect(reading(metre, "spectralBin", { pulses })).toBe("none");
  });

  it("changes the kept events with every threshold step from 0.10 to 0.90", () => {
    const counts = Array.from({ length: 19 }, (_, index) => reading(recorded, "onsetCount", { threshold: Number((0.05 * (index + 1)).toFixed(2)) }));

    expect(counts).toEqual([16, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0]);
  });

  it("ranks bars of two and four beats from the kept events only", () => {
    // Kept at 0.60: half beats 0, 2, 4, 8, 10, 12. Four of six start a two-beat bar, two of six a four-beat bar.
    expect(reading(recorded, "meterScores", { threshold: 0.6 })).toBe("2 beats per bar: 0.56 · 4 beats per bar: 0.24");
    expect(reading(recorded, "meter1", { threshold: 0.6 })).toBe("2 beats per bar");
    // Only the two bar lines remain, so both readings fit perfectly.
    expect(reading(recorded, "meter1", { threshold: 0.8 })).toBe("4 or 2 beats per bar");
    expect(reading(recorded, "meter1", { threshold: 0.05 })).toBe("none above chance");
    expect(reading(recorded, "meter1", { meterBias: "triple" })).toBe("none, 8 beats do not split into bars of 3");
  });

  it("lists halves and doubles or thirds and triples between 40 and 220 BPM", () => {
    expect(reading(recorded, "tempoCandidates", { tempoBpm: 100, meterBias: "duple" })).toBe("100, 50, 200 BPM");
    expect(reading(recorded, "tempoCandidates", { tempoBpm: 60, meterBias: "triple" })).toBe("60, 180 BPM");
    expect(reading(recorded, "tempoCandidates", { tempoBpm: 130, meterBias: "mixed" })).toBe("130, 65, 43.3 BPM");
    expect(reading(recorded, "tempoCandidates", { tempoBpm: 220, meterBias: "duple" })).toBe("220, 110 BPM");
  });
});

describe("rhythm-meter drawings and sounds", () => {
  const present = (id: string) => {
    const presentation = presentationFor("rhythm-meter", id);
    if (!presentation) throw new Error(`Missing presentation ${id}`);
    return presentation;
  };

  it("draws the onsets where the pattern has them and plays them in the same turn", () => {
    const factors = { steps: 8, pulses: 3, rotation: 1 };
    const figure = present(cycles).figure(factors);

    if (figure.kind !== "circle") throw new Error("Expected a circle");
    expect(figure.steps).toBe(8);
    expect(figure.groups[0].positions).toEqual([1 / 8, 4 / 8, 7 / 8]);
    expect(figure.timing).toEqual({ secondsPerUnit: 1.6, loop: 1 });
    const events = present(cycles).sound(factors, 1.6).events ?? [];
    expect(events).toHaveLength(8);
    expect(events.filter((event) => event.gain > 0.12).map((event) => Number(event.at.toFixed(9)))).toEqual([0.2, 0.8, 1.4]);
  });

  it("accents step 1 only when it carries an onset", () => {
    const loudest = (rotation: number) => present(cycles).sound({ steps: 8, pulses: 3, rotation }, 3.2).events?.filter((event) => event.gain === 1).map((event) => event.at);

    expect(loudest(0)).toEqual([0, 1.6]);
    expect(loudest(1)).toEqual([]);
  });

  it("draws the overlap at every lag up to half the cycle", () => {
    const figure = present(metre).figure(factorsFor(metre));

    if (figure.kind !== "stems") throw new Error("Expected stems");
    expect(figure.series[0].stems).toEqual([[1, 0], [2, 3], [3, 2], [4, 1], [5, 4], [6, 0]].map(([x, y]) => ({ x, y })));
    expect(figure.markers?.map((marker) => marker.at)).toEqual([5]);
  });

  it("mutes and silences exactly the events below the threshold, in seconds", () => {
    const factors = { tempoBpm: 120, threshold: 0.75, meterBias: "mixed" };
    const figure = present(recorded).figure(factors);
    const sound = present(recorded).sound(factors, 8);

    if (figure.kind !== "lanes") throw new Error("Expected lanes");
    expect(figure.timing).toEqual({ secondsPerUnit: 1, loop: 4 });
    expect(figure.lanes[0].events.filter((event) => !event.muted)).toEqual([{ at: 0, weight: 0.87 }, { at: 1, weight: 0.77 }, { at: 2, weight: 0.82 }]);
    expect(sound.events?.map((event) => [event.at, event.gain])).toEqual([[0, 0.87], [1, 0.77], [2, 0.82], [4, 0.87], [5, 0.77], [6, 0.82]]);
    expect(present(recorded).sound({ ...factors, threshold: 0.95 }, 8).events).toBeNull();
  });
});
