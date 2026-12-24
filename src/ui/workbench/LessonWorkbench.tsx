import type { ReactElement } from "react";
import { lessonStages } from "../../learning/stages";
import { EvidencePanel } from "./EvidencePanel";
import { InquiryStage, type StageProps } from "./InquiryStage";
import { LessonHead } from "./LessonHead";

export type LessonWorkbenchProps = StageProps & Readonly<{
  claimIds: readonly string[];
  domain: Readonly<{ number: number; title: string }> | undefined;
  onRestart: () => void;
}>;

export function LessonWorkbench({ claimIds, domain, onRestart, ...stage }: LessonWorkbenchProps): ReactElement {
  const { attempt, lesson, runtime } = stage;
  const position = lessonStages.indexOf(attempt.stage);
  const revealed = position >= lessonStages.indexOf("experiment");
  return (
    <section aria-label={`${lesson.title} workbench`} className={`mm-workbench mm-workbench--${attempt.stage}`}>
      <div id="mm-current-task" tabIndex={-1}><LessonHead domain={domain} lesson={lesson} poster={attempt.stage === "orient"} /></div>
      <section aria-label="Current inquiry stage" className="mm-stage"><InquiryStage {...stage} /></section>
      {revealed && runtime.limit ? <aside aria-labelledby="mm-limit-heading" className="mm-limit"><h2 id="mm-limit-heading">Limit of the model</h2><p>{runtime.limit}</p></aside> : null}
      <EvidencePanel claimIds={claimIds} sourceIds={lesson.sourceIds} />
      {position > 0 ? <footer className="mm-lesson-foot"><button className="mm-text-action" onClick={onRestart} type="button">Restart lesson</button></footer> : null}
    </section>
  );
}
