import type { ReactElement } from "react";
import { lessonStages, type LessonStage } from "../../learning/stages";

/** Stages carry rehearsal numbers, so a class can say "we are at 4". */
export function StageRail({ stage }: Readonly<{ stage: LessonStage }>): ReactElement {
  const current = lessonStages.indexOf(stage);
  return (
    <nav aria-label="Inquiry progress" className="mm-stage-rail">
      <ol>
        {lessonStages.map((item, index) => {
          const state = index < current ? "done" : index === current ? "current" : "ahead";
          return (
            <li aria-current={state === "current" ? "step" : undefined} className={`mm-stage-rail__stage mm-stage-rail__stage--${state}`} key={item}>
              <span className="mm-stage-rail__number">{index + 1}</span>
              <span className="mm-stage-rail__label">{stageLabel(item)}{state === "done" ? <span className="sr-only"> (done)</span> : null}</span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function stageLabel(stage: LessonStage): string {
  return `${stage[0].toUpperCase()}${stage.slice(1)}`;
}
