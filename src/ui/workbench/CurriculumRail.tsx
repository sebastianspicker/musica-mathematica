import type { MouseEvent, ReactElement } from "react";
import type { DomainDefinition, LessonDefinition } from "../../curriculum/contracts";
import { lessonStages, type LessonStage } from "../../learning/stages";
import { DomainGlyph } from "../DomainGlyph";

export type CurriculumRailProps = Readonly<{
  domains: readonly DomainDefinition[];
  activeLesson: LessonDefinition;
  lessonHref: (lesson: LessonDefinition) => string;
  /** Stage of a lesson with work in it; undefined when it has not been started. */
  lessonStage: (lesson: LessonDefinition) => LessonStage | undefined;
  onNavigate: (lesson: LessonDefinition) => void;
}>;

/** All 24 lessons as eight rows of three. */
export function CurriculumRail({ domains, activeLesson, lessonHref, lessonStage, onNavigate }: CurriculumRailProps): ReactElement {
  return (
    <nav aria-label="Lessons by domain" className="mm-index">
      <ol>
        {domains.map((domain) => (
          <li className="mm-index__domain" key={domain.id}>
            <div className="mm-index__head">
              <span className="mm-index__number">{domain.number}</span>
              <div><h3>{domain.title}</h3><p>{domain.description}</p></div>
              <DomainGlyph domainId={domain.id} />
            </div>
            <ol className="mm-index__lessons">
              {domain.lessons.map((lesson) => (
                <li key={lesson.id}>
                  <a aria-current={lesson === activeLesson ? "page" : undefined} className="mm-index__lesson" href={lessonHref(lesson)} onClick={(event) => { if (isPlainClick(event)) onNavigate(lesson); }}>
                    <span className="mm-index__level">{lesson.level}</span>
                    <span className="mm-index__title">{lesson.title}</span>
                    <StageProgress stage={lessonStage(lesson)} />
                  </a>
                </li>
              ))}
            </ol>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** A click that opens a new tab or window leaves this page as it is. */
export function isPlainClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** Progress in words, with eight squares for a quick look. */
export function StageProgress({ stage }: Readonly<{ stage: LessonStage | undefined }>): ReactElement {
  if (!stage) return <span className="mm-progress">Not started</span>;
  const done = lessonStages.indexOf(stage) + 1;
  return (
    <span className="mm-progress">
      <svg aria-hidden="true" className="mm-progress__squares" focusable="false" viewBox="0 0 95 11">
        {lessonStages.map((item, index) => <rect className={index < done ? undefined : "mm-progress__open"} height="9" key={item} width="9" x={index * 12 + 1} y="1" />)}
      </svg>
      {stage === "debrief" ? "Done" : `Stage ${done} of ${lessonStages.length}`}
    </span>
  );
}
