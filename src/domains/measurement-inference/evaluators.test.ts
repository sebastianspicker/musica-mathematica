import { describe, expect, it } from "vitest";
import { defaultFactorsFor, type FactorValue } from "../../curriculum/contracts";
import { claimById } from "../../curriculum/evidence";
import { createCurriculumRegistry } from "../../curriculum/registry";
import { measurementInferenceDomain } from "./index";
import { deterministicCenteredSample, meanInterval95, quantile, recoverTempoFromOnsets, studentT95 } from "./model";

const { evaluatorFor, presentationFor, lessonById } = createCurriculumRegistry([measurementInferenceDomain]);

const uncertainty = "provenance-and-uncertainty";
const recovery = "recovering-parameters";
const comparison = "compare-without-grading";

const factorsFor = (id: string, changes: Record<string, FactorValue> = {}) => {
  const lesson = lessonById("measurement-inference", id);
  if (!lesson) throw new Error(`Missing lesson ${id}`);
  return { ...defaultFactorsFor(lesson), ...changes };
};
const evaluate = (id: string, changes: Record<string, FactorValue> = {}) => evaluatorFor("measurement-inference", id)(factorsFor(id, changes));
const reading = (id: string, observableId: string, changes: Record<string, FactorValue> = {}) => (
  evaluate(id, changes).observables.find((observable) => observable.id === observableId)?.value
);

describe("measurement-inference models", () => {
  it("builds the 95% interval from Student's t with n - 1 degrees of freedom", () => {
    // Mean 5, squared deviations sum to 32, s = sqrt(32 / 7), t(7) = 2.365.
    const interval = meanInterval95([2, 4, 4, 4, 5, 5, 7, 9]);

    expect(interval.lower).toBeCloseTo(3.212, 3);
    expect(interval.upper).toBeCloseTo(6.788, 3);
    expect(() => meanInterval95([5])).toThrow("at least two values");
  });

  it.each([[3, 3.182], [7, 2.365], [23, 2.069], [30, 2.042], [31, 2.0395], [40, 2.021], [60, 2], [120, 1.98]])("uses the published t factor for %i degrees of freedom", (df, factor) => {
    expect(studentT95(df)).toBeCloseTo(factor, 3);
  });

  it("interpolates quartiles and reads the tempo from the median gap", () => {
    expect([0.25, 0.5, 0.75].map((share) => quantile([4, 1, 3, 2], share))).toEqual([1.75, 2.5, 3.25]);
    expect(recoverTempoFromOnsets([0, 0.5, 1.5, 2]).estimatedBpm).toBe(120);
  });

  it("gives neighbouring seeds clearly different first samples", () => {
    const first = Array.from({ length: 10 }, (_, seed) => deterministicCenteredSample(0, 1, 1, seed)[0]).sort((a, b) => a - b);
    for (let index = 1; index < first.length; index += 1) expect(first[index] - first[index - 1]).toBeGreaterThanOrEqual(0.01);
  });
});

describe("measurement-inference evaluators", () => {
  it("cites neither measured-observation nor transcription-hypothesis claims for synthetic fixtures", () => {
    for (const lesson of measurementInferenceDomain.definition.lessons) {
      for (const observable of evaluate(lesson.id).observables) {
        expect(["measured-observation", "transcription-hypothesis"]).not.toContain(claimById(observable.claimId)?.kind);
      }
    }
  });

  it("prints an interval that crosses zero with a minus sign and says whether it holds the true value", () => {
    expect(reading(uncertainty, "interval", { trueValue: 0 })).toMatch(/^−\d+\.\d\d to \d+\.\d\d$/);
    expect(reading(uncertainty, "containsTrue", { trueValue: 0 })).toBe("yes");
    const verdicts = Array.from({ length: 200 }, (_, seed) => {
      const [lower, upper] = String(reading(uncertainty, "interval", { seed })).split(" to ").map(Number);
      const contains = reading(uncertainty, "containsTrue", { seed }) === "yes";
      if (Math.min(Math.abs(lower - 100), Math.abs(upper - 100)) > 0.01) expect(contains).toBe(lower < 100 && upper > 100);
      return contains;
    });
    // Close to 95 in 100, but not all of them.
    const share = verdicts.filter(Boolean).length / verdicts.length;
    expect(share).toBeGreaterThan(0.9);
    expect(share).toBeLessThan(1);
  });

  it("narrows the interval to about half with four times the values", () => {
    const ratio = Number(reading(uncertainty, "intervalWidth", { sampleCount: 96 })) / Number(reading(uncertainty, "intervalWidth"));
    expect(ratio).toBeGreaterThan(0.4);
    expect(ratio).toBeLessThan(0.6);
  });

  it("recovers the tempo exactly without variation and shows no rounding noise", () => {
    for (const tempoBpm of [42, 97, 220]) {
      expect(Object.is(reading(recovery, "error", { tempoBpm, jitterMs: 0 }), 0)).toBe(true);
      expect(new Set(evaluate(recovery, { tempoBpm, jitterMs: 0 }).trace.map((point) => point.y)).size).toBe(1);
    }
  });

  it("signs the recovery error as recovered minus generating tempo", () => {
    const recovered = Number(reading(recovery, "recovered", { jitterMs: 60 }));
    expect(reading(recovery, "error", { jitterMs: 60 })).toBeCloseTo(recovered - 120, 2);
    expect(Math.abs(recovered - 120)).toBeGreaterThan(0.1);
  });

  it("separates the middle half from its width", () => {
    const { result } = evaluate(comparison);

    expect(result).toBe("Median +26.5 ms, middle half +19.0 to +33.2 ms");
    expect(reading(comparison, "middleHalf")).toBe("+19.0 to +33.2");
    expect(reading(comparison, "iqr")).toBeCloseTo(14.2, 1);
  });

  it("says in words where the events fall, and when the middle half includes zero", () => {
    expect(reading(comparison, "direction")).toBe("The median is 26.5 ms later than the reference; the whole middle half is later.");
    expect(reading(comparison, "direction", { offsetMs: 0 })).toBe("The median is 4.5 ms later than the reference; the middle half includes zero.");
    expect(reading(comparison, "direction", { offsetMs: -40, spreadMs: 0 })).toBe("The median is 40.0 ms earlier than the reference; the whole middle half is earlier.");
    expect(reading(comparison, "direction", { offsetMs: 0, spreadMs: 0 })).toBe("The median is within 1 ms of the reference; the middle half includes zero.");
  });

  it("never prints a negative zero", () => {
    expect(Object.is(reading(comparison, "median", { offsetMs: 1, seed: 1 }), -0)).toBe(false);
    expect(evaluate(comparison, { offsetMs: 0, spreadMs: 0 }).result).toBe("Median 0.0 ms, middle half 0.0 to 0.0 ms");
  });
});

describe("measurement-inference drawings and sounds", () => {
  const present = (id: string) => {
    const presentation = presentationFor("measurement-inference", id);
    if (!presentation) throw new Error(`Missing presentation ${id}`);
    return presentation;
  };
  const dots = (id: string, changes: Record<string, FactorValue> = {}) => {
    const figure = present(id).figure(factorsFor(id, changes));
    if (figure.kind !== "dots") throw new Error("Expected dots");
    return figure;
  };

  it.each([
    [uncertainty, { sampleCount: 4, noise: 40 }],
    [uncertainty, { noise: 0 }],
    [recovery, { tempoBpm: 220, jitterMs: 120 }],
    [recovery, { jitterMs: 0 }],
    [comparison, { offsetMs: -150, spreadMs: 100 }],
    [comparison, { spreadMs: 0 }],
  ])("keeps every mark of %s with %o on the axis", (id, changes) => {
    for (let seed = 0; seed < 40; seed += 1) {
      const { axis, values, center, interval, reference } = dots(id, { ...changes, seed });
      for (const position of [...values, center.at, interval.from, interval.to, reference?.at ?? center.at]) {
        expect(position).toBeGreaterThanOrEqual(axis.min);
        expect(position).toBeLessThanOrEqual(axis.max);
      }
    }
  });

  it("marks the generating value, the true beat and zero as references", () => {
    expect(dots(uncertainty, { trueValue: 50 }).reference?.at).toBe(50);
    expect(dots(recovery, { tempoBpm: 100 }).reference?.at).toBe(600);
    expect(dots(comparison).reference?.at).toBe(0);
  });

  it("plays the onsets whose gaps are drawn, then repeats them", () => {
    const factors = { tempoBpm: 120, sampleCount: 6, jitterMs: 30 };
    const events = present(recovery).sound(factorsFor(recovery, factors), 8).events ?? [];
    const gaps = events.slice(1, 6).map((event, index) => (event.at - events[index].at) * 1000);

    dots(recovery, factors).values.forEach((value, index) => { expect(gaps[index]).toBeCloseTo(value, 5); });
    expect(events[6].at).toBeCloseTo(3, 9);
  });

  it("plays each pair with the low click later for a positive and earlier for a negative difference", () => {
    const heard = (offsetMs: number) => {
      const events = present(comparison).sound(factorsFor(comparison, { offsetMs, spreadMs: 0 }), 8).events ?? [];
      const times = (frequencyHz: number) => events.filter((event) => event.frequencyHz === frequencyHz).map((event) => event.at);
      expect(times(1320)).toHaveLength(times(660).length);
      return [times(1320)[1], times(660)[1]];
    };

    expect(heard(100)[0]).toBeCloseTo(0.5, 9);
    expect(heard(100)[1]).toBeCloseTo(0.6, 9);
    expect(heard(-100)[0]).toBeCloseTo(0.6, 9);
    expect(heard(-100)[1]).toBeCloseTo(0.5, 9);
  });

  it("explains why the uncertainty lesson is silent", () => {
    expect(present(uncertainty).sound(factorsFor(uncertainty), 8).events).toBeNull();
  });
});
