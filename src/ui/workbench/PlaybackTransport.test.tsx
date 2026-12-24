import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlaybackTransport, type PlaybackTransportProps } from "./PlaybackTransport";

const nothing = () => undefined;
const props: PlaybackTransportProps = {
  duration: 8,
  playback: { playhead: 0, running: false, soundOn: false, volume: 0.35, moving: true, problem: null },
  runs: ["Run A", "Run B"],
  heardRun: 1,
  sound: { audible: true, text: "A click on every beat." },
  timed: true,
  onHear: nothing, onPause: nothing, onPlay: nothing, onReset: nothing, onStep: nothing, onMovingChange: nothing, onSoundChange: nothing, onVolumeChange: nothing,
};
const render = (changes: Partial<PlaybackTransportProps>) => renderToStaticMarkup(<PlaybackTransport {...props} {...changes} />);

describe("playback transport", () => {
  it("keeps sound off until it is asked for, and shows the volume only then", () => {
    expect(render({})).toContain("Sound</label>");
    expect(render({})).not.toContain("Volume");
    const on = render({ playback: { ...props.playback, soundOn: true } });
    expect(on).toContain("Volume");
    expect(on).toContain('value="35"');
  });

  it("can play while the moving line is switched off", () => {
    const markup = render({ playback: { ...props.playback, moving: false } });
    expect(/<button[^>]*>(?:<svg[\s\S]*?<\/svg>)?Play/.exec(markup)?.[0]).not.toContain("disabled");
  });

  it("lets the learner choose the run to hear", () => {
    const markup = render({});
    expect(markup).toMatch(/type="radio"[^>]*\/>Run A/);
    expect(/<input[^>]*checked=""[^>]*\/>Run B/.test(markup)).toBe(true);
    expect(render({ runs: ["Run A"], heardRun: 0 })).not.toContain('type="radio"');
  });

  it("gives the reason instead of a silent play button, and no line where nothing moves", () => {
    const silent = render({ sound: { audible: false, text: "These values have no pitch." }, timed: false });
    expect(silent).toContain("These values have no pitch.");
    expect(silent).not.toContain("<button");
    const untimed = render({ timed: false });
    expect(untimed).toContain("Play");
    expect(untimed).not.toContain("Step 0.5 s");
    expect(untimed).not.toContain("Moving line");
  });
});
