import { Component, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { defaultFactorsFor, type FactorValue, type LessonDefinition } from "../../curriculum/contracts";
import { evidenceClaimIdsFor } from "../../curriculum/evidence";
import type { CurriculumRegistry } from "../../curriculum/registry";
import type { LessonAttemptV2 } from "../../learning/portfolio/schema";
import { formatObservable } from "../../ui/format";
import { LessonErrorFallback } from "../../ui/workbench/LessonErrorFallback";
import { LessonWorkbench } from "../../ui/workbench/LessonWorkbench";
import { AudioInputController } from "../audio/AudioInputController";
import { usePlayer } from "../playback/usePlayer";
import type { Drafts } from "../portfolio/drafts";
import { EmptyFigure, useRunMedia } from "./LessonStageMedia";
import { useLessonController, type LessonController } from "./useLessonController";

export type LessonWorkbenchControllerProps = Readonly<{
  curriculum: CurriculumRegistry;
  lesson: LessonDefinition;
  attempt: LessonAttemptV2;
  drafts: Drafts;
  initialFactors?: Readonly<Record<string, FactorValue>>;
  debriefActions: ReactElement | null;
  presentationMode?: boolean;
  onAttemptChange: (attempt: LessonAttemptV2) => void;
  onPersistenceMessage: (message: string | null) => void;
  onRestart: () => void;
}>;

/** Keeps a defect in one lesson away from the others. */
export class LessonWorkbenchController extends Component<LessonWorkbenchControllerProps, { failed: boolean; useDefaults: boolean }> {
  override state = { failed: false, useDefaults: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidUpdate(_previous: LessonWorkbenchControllerProps, { failed }: { failed: boolean }): void {
    // The button that was just used is gone, or the lesson is; either way focus needs a place.
    if (failed !== this.state.failed) document.getElementById(this.state.failed ? "mm-stage-heading" : "mm-current-task")?.focus();
  }

  private readonly retry = (): void => {
    this.setState({ failed: false, useDefaults: true });
  };

  override render(): ReactElement {
    const { initialFactors, lesson, onRestart } = this.props;
    if (this.state.failed) return <LessonErrorFallback lessonTitle={lesson.title} onRestart={onRestart} onRetry={this.retry} />;
    return <LessonSession {...this.props} initialFactors={this.state.useDefaults ? defaultFactorsFor(lesson) : initialFactors} />;
  }
}

function LessonSession(props: LessonWorkbenchControllerProps): ReactElement {
  const { attempt, curriculum, debriefActions, lesson, onRestart, presentationMode = false } = props;
  const controller = useLessonController(props);
  const player = usePlayer(lesson.protocol.durationSeconds);
  const presentation = curriculum.presentationFor(lesson.domainId, lesson.id);
  if (!presentation) throw new Error(`${lesson.id} has no drawing.`);
  const media = useRunMedia({ attempt, capturing: controller.capturing, evaluation: controller.evaluation, large: presentationMode, lesson, player, presentation, runs: controller.runs });
  const claimIds = useMemo(
    () => evidenceClaimIdsFor(lesson.claimIds, controller.runs.flatMap((run) => run.observables.map((observable) => observable.claimId))),
    [controller.runs, lesson],
  );
  const beforeCommitment = attempt.stage === "orient" || attempt.stage === "predict";
  const domain = curriculum.domainById(lesson.domainId);
  const audioInput = attempt.stage === "experiment" && controller.inputMode !== "synthetic" ? (
    <AudioInputController
      factors={controller.factors}
      lesson={lesson}
      mode={controller.inputMode}
      onAnalysis={controller.setAudioEvaluation}
      onBusyChange={controller.setAudioBusy}
      onCaptureStart={player.pause}
    />
  ) : null;

  return (
    <>
      <LessonWorkbench
        attempt={attempt}
        audioInput={audioInput}
        claimIds={claimIds}
        debriefActions={debriefActions}
        domain={domain}
        figure={beforeCommitment ? <EmptyFigure large={presentationMode} lesson={lesson} presentation={presentation} /> : media.figure}
        lesson={lesson}
        onRestart={onRestart}
        runtime={controller}
        transport={beforeCommitment ? null : media.transport}
      />
      {attempt.stage === "experiment" ? <SettledReadings controller={controller} lesson={lesson} /> : null}
    </>
  );
}

const settleMilliseconds = 700;

/** Says the main readings once a setting has stopped changing, for people who cannot see the drawing move. */
function SettledReadings({ controller: { factors, runs }, lesson }: Readonly<{ controller: LessonController; lesson: LessonDefinition }>): ReactElement {
  const [text, setText] = useState("");
  const announced = useRef(factors);
  const shown = runs.at(-1);
  useEffect(() => {
    if (announced.current === factors) return;
    const timer = setTimeout(() => {
      announced.current = factors;
      const readings = shown?.observables.filter(({ id }) => lesson.keyObservableIds.includes(id)) ?? [];
      setText(readings.map((observable) => `${observable.label} ${formatObservable(observable)}`).join(", "));
    }, settleMilliseconds);
    return () => { clearTimeout(timer); };
  }, [factors, lesson, shown]);
  return <p className="sr-only" role="status">{text}</p>;
}
