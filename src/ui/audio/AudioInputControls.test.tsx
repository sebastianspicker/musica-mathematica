import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { FileControls, MicrophoneControls, selectionLimits, type AudioPhase } from "./AudioInputControls";
import { parseBoundedNumber } from "./BoundedNumberInput";

const microphone = (phase: AudioPhase) => renderToStaticMarkup(
  <MicrophoneControls durationSeconds={8} maximumSeconds={20} minimumSeconds={5} onCancel={vi.fn()} onDurationChange={vi.fn()} onFinish={vi.fn()} onStart={vi.fn()} phase={phase} secondsLeft={3} settings={{ autoGainControl: false, sampleRate: 48_000 }} />,
);
const file = (phase: AudioPhase, fileSeconds: number | null) => renderToStaticMarkup(
  <FileControls fileSeconds={fileSeconds} maximumSelectionSeconds={30} onAnalyze={vi.fn()} onCancel={vi.fn()} onFileChange={vi.fn()} onSelectionDurationChange={vi.fn()} onSelectionStartChange={vi.fn()} phase={phase} selectionDuration={2} selectionStart={1} />,
);

describe("numbers typed into a field", () => {
  it.each([["12", 12], ["2.5", 2.5], ["0.5", 0.5], ["20", 20]])("accepts %j", (draft, value) => {
    expect(parseBoundedNumber(draft, 0.1, 20)).toBe(value);
  });
  it.each(["", " ", "0", "20.1", "abc", "1e999"])("rejects %j", (draft) => {
    expect(parseBoundedNumber(draft, 0.1, 20)).toBeNull();
  });
});

describe("limits of the chosen part", () => {
  it.each([
    [3, 0, 2.9, 3], [3.3, 1.1, 3.2, 2.2], [3.04, 0, 2.9, 3], [60, 0, 59.9, 30], [60, 50, 59.9, 10], [null, 0, 89.9, 30],
  ])("of a %s s file from %s s", (length, start, maximumStart, maximumDuration) => {
    expect(selectionLimits(length, start, 30)).toEqual({ maximumStart, maximumDuration });
  });
});

describe("capture controls", () => {
  it("names what it waits for, and offers to stop only while recording", () => {
    expect(microphone("idle")).toContain("Record 8 s");
    expect(microphone("idle")).not.toContain("Cancel");
    expect(microphone("preparing")).toContain("Getting ready…");
    expect(microphone("permission")).toContain("Waiting for permission…");
    expect(microphone("capturing")).toContain("Stop and analyse");
    expect(microphone("capturing")).toContain("3 s left");
    expect(microphone("finishing")).toContain("Working out the result…");
    for (const phase of ["preparing", "permission", "capturing", "finishing"] as const) expect(microphone(phase)).toContain("Cancel");
  });

  it("shows the settings the browser applied in words", () => {
    expect(microphone("idle")).toContain("<dt>Auto gain control</dt><dd>off</dd>");
  });

  it("shows the length of the file and can cancel its analysis", () => {
    expect(file("idle", null)).not.toContain("Length of the file");
    expect(file("idle", 3)).toContain("Length of the file: 3.0 s");
    expect(file("idle", 3)).toContain("Analyse this part");
    expect(file("analysing", 3)).toContain("Cancel");
  });
});
