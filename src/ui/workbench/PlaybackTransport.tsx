import { useId, type ReactElement } from "react";
import { InterfaceIcon } from "../Icon";

export type PlaybackView = Readonly<{ playhead: number; running: boolean; soundOn: boolean; volume: number; moving: boolean; problem: string | null }>;

export type PlaybackTransportProps = Readonly<{
  duration: number;
  playback: PlaybackView;
  /** The runs that can be heard, in the order they are drawn. */
  runs: readonly string[];
  heardRun: number;
  /** What there is to hear, or why there is nothing. */
  sound: Readonly<{ audible: boolean; text: string }>;
  /** False when nothing in the drawing moves with time. */
  timed: boolean;
  /** A microphone capture is running, which would record the playback. */
  capturing?: boolean;
  onHear: (run: number) => void;
  onPause: () => void;
  onPlay: () => void;
  onReset: () => void;
  onStep: () => void;
  onMovingChange: (moving: boolean) => void;
  onSoundChange: (on: boolean) => void;
  onVolumeChange: (volume: number) => void;
}>;

export function PlaybackTransport(props: PlaybackTransportProps): ReactElement {
  const { capturing = false, playback, sound, timed } = props;
  const groupName = useId();
  // Without sound and without anything that moves, a play button would do nothing.
  if (!sound.audible && !timed) return <p className="mm-transport__text">{sound.text}</p>;
  return (
    <div aria-label="Playback" className="mm-transport" role="group">
      <div className="mm-transport__row">
        <button disabled={capturing} onClick={playback.running ? props.onPause : props.onPlay} type="button"><InterfaceIcon name={playback.running ? "pause" : "play"} />{playback.running ? "Pause" : "Play"}</button>
        {timed ? <button aria-disabled={playback.running || playback.playhead >= props.duration} onClick={props.onStep} type="button"><InterfaceIcon name="step" />Step 0.5 s</button> : null}
        <button onClick={props.onReset} type="button"><InterfaceIcon name="reset" />Reset</button>
        <span className="mm-transport__time">{playback.playhead.toFixed(1)} / {props.duration.toFixed(1)} s</span>
      </div>
      <div className="mm-transport__row">
        {props.runs.length > 1 ? (
          <fieldset className="mm-transport__runs">
            <legend>Play</legend>
            {props.runs.map((run, index) => <label key={run}><input checked={index === props.heardRun} name={groupName} onChange={() => { props.onHear(index); }} type="radio" />{run}</label>)}
          </fieldset>
        ) : null}
        {sound.audible ? <label className="mm-check"><input checked={playback.soundOn} onChange={(event) => { props.onSoundChange(event.currentTarget.checked); }} type="checkbox" />Sound</label> : null}
        {sound.audible && playback.soundOn ? <label className="mm-transport__volume">Volume<input max="100" min="0" onChange={(event) => { props.onVolumeChange(event.currentTarget.valueAsNumber / 100); }} type="range" value={Math.round(playback.volume * 100)} /></label> : null}
        {timed ? <label className="mm-check"><input checked={playback.moving} onChange={(event) => { props.onMovingChange(event.currentTarget.checked); }} type="checkbox" />Moving line</label> : null}
      </div>
      <p className="mm-transport__text">{capturing ? "Playback waits until the microphone recording has ended." : sound.text}</p>
      <div role="status">{playback.problem ? <p className="mm-notice"><InterfaceIcon name="warning" />{playback.problem}</p> : null}</div>
    </div>
  );
}
