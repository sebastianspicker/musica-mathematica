import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LessonDefinition, NumberFactor } from "../../curriculum/contracts";
import { FactorInspector, parseFactorNumber, stepNumberFactorValue } from "./FactorInspector";

const factor: NumberFactor = { id: "number", label: "Test value", kind: "number", min: 0, max: 1, step: 0.1, defaultValue: 0.5, help: "Test range" };

const lesson: LessonDefinition = {
  id: "test-lesson", domainId: "phase-proportion", number: 1, level: "foundation", title: "Test lesson", shortTitle: "Test", question: "What changes?", objective: "Compare values", equation: "x", equationCaption: "Test value", predictionPrompt: "Predict", experimentPrompt: "Experiment", interpretationPrompt: "Explain", transferPrompt: "Transfer", performPrompt: "Play.", suggestedChange: { factorId: "number", value: 1 }, keyObservableIds: [], inputModes: ["synthetic"], factors: [factor],
  claimIds: [], sourceIds: [], protocol: { id: "test-protocol", deterministic: true, durationSeconds: 1 },
};

describe("number settings", () => {
  it("steps precisely and stops at the ends", () => {
    expect(stepNumberFactorValue(0.2, factor, 1)).toBe(0.3);
    expect(stepNumberFactorValue(1, factor, 1)).toBe(1);
    expect(stepNumberFactorValue(0, factor, -1)).toBe(0);
  });

  it.each([
    ["0.5", 0.5], ["0,5", 0.5], [" .5 ", 0.5], ["1.", 1], ["0.30000000000000004", 0.30000000000000004],
    ["", null], ["-", null], ["1e-1", null], ["0x1", null], ["2", null], ["0.55", null], ["-0.1", null], ["NaN", null],
  ])("reads %j as %s", (text, expected) => {
    expect(parseFactorNumber(text, factor)).toBe(expected);
  });

  it("reads a real minus sign", () => {
    expect(parseFactorNumber("−0,5", { ...factor, min: -1 })).toBe(-0.5);
  });

  it("reads large numbers as the page writes them", () => {
    const large = { ...factor, min: 20, max: 30_000, step: 1 };
    expect(["30,000", "30000", "1,250", "20"].map((text) => parseFactorNumber(text, large))).toEqual([30_000, 30_000, 1250, 20]);
    expect(["30,00", "3,0000", "1,2,345"].map((text) => parseFactorNumber(text, large))).toEqual([30, null, null]);
    expect(parseFactorNumber("0,125", { ...factor, step: 0.001 })).toBe(0.125);
  });

  it("names the steppers and tells assistive technology the range", () => {
    const markup = renderToStaticMarkup(<FactorInspector audioInput={null} inputMode="synthetic" lesson={lesson} onFactorChange={() => undefined} onInputModeChange={() => undefined} values={{ number: 1 }} />);
    expect(markup).toContain('aria-label="Decrease Test value"');
    expect(markup).toMatch(/aria-disabled="true" aria-label="Increase Test value"/);
    expect(markup).toContain('aria-valuemin="0"');
    expect(markup).toContain('aria-valuemax="1"');
    expect(markup).toContain('role="spinbutton"');
  });
});
