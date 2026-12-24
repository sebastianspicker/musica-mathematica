/** The lesson's drawing at the width it is shown, and the transport that plays it. */
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactElement } from "react";
import { defaultFactorsFor, type EvaluationOutput, type LessonDefinition, type TraceAxes } from "../../curriculum/contracts";
import type { LessonPresentation, LessonSound, SoundEvent } from "../../curriculum/presentation";
import type { LessonAttemptV2 } from "../../learning/portfolio/schema";
import { LessonFigure } from "../../ui/figures/LessonFigure";
import { MeasuredPlot } from "../../ui/figures/MeasuredPlot";
import { PlaybackTransport, type PlaybackTransportProps } from "../../ui/workbench/PlaybackTransport";
import type { RunView } from "../../ui/workbench/types";
import type { Player } from "../playback/player";
import { useElementSize } from "../useElementSize";
import { isMeasuredRun, picturesOf, type RunPicture } from "./lessonRuns";

/** The axes of a finished recording; a stored run keeps the curve but not their names. */
const recordingAxes: TraceAxes = { x: { label: "Time", unit: "s" }, y: { label: "", unit: null } };
const noEvents: readonly SoundEvent[] = [];
const recordingSound: LessonSound = { events: null, reason: "A recording is analysed but not kept, so it cannot be played back." };

/** Axes without any result, for the stages before the prediction is committed. */
export function EmptyFigure({ lesson, presentation, large }: Readonly<{ lesson: LessonDefinition; presentation: LessonPresentation; large: boolean }>): ReactElement {
  const [follow, { room, width }] = useElementSize();
  const runs = useMemo(() => [{ label: "", caption: "", recorded: true, figure: presentation.figure(defaultFactorsFor(lesson)) }], [lesson, presentation]);
  return <div className="mm-figure-frame" ref={follow}><LessonFigure empty large={large} room={room} runs={runs} width={width} /></div>;
}

export type RunMediaProps = Readonly<{
  attempt: LessonAttemptV2;
  capturing: boolean;
  /** Result of the current settings, with the axes of a running microphone preview. */
  evaluation: EvaluationOutput | null;
  large: boolean;
  lesson: LessonDefinition;
  player: Player;
  presentation: LessonPresentation;
  runs: readonly RunView[];
}>;

export type RunMedia = Readonly<{ figure: ReactElement; transport: ReactElement }>;

export function useRunMedia({ attempt, capturing, evaluation, large, lesson, player, presentation, runs }: RunMediaProps): RunMedia {
  const [heard, setHeard] = useState<string | null>(null);
  const pictures = useMemo(() => picturesOf(lesson, presentation, runs.filter((run) => !isMeasuredRun(run))), [lesson, presentation, runs]);
  const chosen = pictures.findIndex(({ run }) => run.label === heard);
  const heardRun = chosen >= 0 ? chosen : pictures.length - 1;
  const sound = pictures.at(heardRun)?.sound ?? recordingSound;
  const timed = pictures.at(heardRun)?.run.figure.timing !== undefined;
  const events = sound.events ?? noEvents;

  useEffect(() => { player.setEvents(events); }, [events, player]);
  // Each stage starts at the beginning, and a chosen run belongs to the stage it was chosen in.
  useEffect(() => {
    player.reset();
    setHeard(null);
  }, [attempt.stage, player]);

  return {
    figure: <RunFigures attempt={attempt} evaluation={evaluation} heardRun={heardRun} large={large} pictures={pictures} player={player} runs={runs} />,
    transport: (
      <RunTransport
        capturing={capturing}
        duration={lesson.protocol.durationSeconds}
        heardRun={heardRun}
        onHear={(index) => { setHeard(pictures[index].run.label); }}
        player={player}
        runs={pictures.map(({ run }) => run.label)}
        sound={{ audible: sound.events !== null, text: sound.events === null ? sound.reason : sound.description }}
        timed={timed}
      />
    ),
  };
}

type RunTransportProps = Pick<PlaybackTransportProps, "capturing" | "duration" | "heardRun" | "onHear" | "runs" | "sound" | "timed"> & Readonly<{ player: Player }>;

/** Follows the clock by itself, so that a running clock does not render the lesson again. */
function RunTransport({ player, ...props }: RunTransportProps): ReactElement {
  const playback = useSyncExternalStore(player.subscribe, player.getSnapshot, player.getSnapshot);
  return (
    <PlaybackTransport
      {...props}
      onMovingChange={player.setMoving}
      onPause={player.pause}
      onPlay={player.play}
      onReset={player.reset}
      onSoundChange={player.setSoundOn}
      onStep={() => { player.step(0.5); }}
      onVolumeChange={player.setVolume}
      playback={playback}
    />
  );
}

type RunFiguresProps = Pick<RunMediaProps, "attempt" | "evaluation" | "large" | "player" | "runs"> & Readonly<{ pictures: readonly RunPicture[]; heardRun: number }>;

function RunFigures({ attempt, evaluation, heardRun, large, pictures, player, runs }: RunFiguresProps): ReactElement {
  const [follow, { room, width }] = useElementSize();
  const measured = runs.filter(isMeasuredRun).at(-1);
  const trial = measured?.recorded ? attempt.trials.find((candidate) => candidate.id === measured.id) : undefined;
  return (
    <div className="mm-figure-frame" ref={follow}>
      {pictures.length > 0 ? <LessonFigure large={large} playedRun={heardRun} playhead={{ subscribe: player.subscribe, read: player.drawnPlayhead }} room={room} runs={pictures.map(({ run }) => run)} width={width} /> : null}
      {trial ? <MeasuredPlot axes={recordingAxes} label={trial.id} large={large} trace={trial.trace} width={width} /> : null}
      {measured && !trial ? (
        evaluation
          ? <MeasuredPlot axes={evaluation.traceAxes} label={evaluation.headline} large={large} trace={evaluation.trace} width={width} />
          : <p className="mm-figure-frame__pending">Nothing analysed yet. Record or choose a file to see its curve here.</p>
      ) : null}
    </div>
  );
}
