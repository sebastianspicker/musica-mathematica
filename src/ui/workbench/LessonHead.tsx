import type { ReactElement } from "react";
import type { LessonDefinition } from "../../curriculum/contracts";
import { Equation, TextWithSymbols } from "../Equation";

export type LessonHeadProps = Readonly<{
  lesson: LessonDefinition;
  domain: Readonly<{ number: number; title: string }> | undefined;
  /** The opening page sets the title as a poster and leaves the equation out. */
  poster: boolean;
}>;

export function LessonHead({ lesson, domain, poster }: LessonHeadProps): ReactElement {
  return (
    <div className={`mm-lesson-head${poster ? " mm-lesson-head--poster" : ""}`}>
      <div className="mm-lesson-head__identity">
        <h1>{lesson.title}</h1>
        <p className="mm-lesson-head__question">{lesson.question}</p>
        <p className="mm-lesson-head__place">{domain ? `Domain ${domain.number}, ${domain.title}. ` : ""}Lesson {lesson.number}, {lesson.level}.</p>
      </div>
      {poster ? null : (
        <aside aria-label="Lesson equation" className="mm-lesson-head__equation">
          <p className="mm-lesson-head__formula"><Equation source={lesson.equation} /></p>
          <p><TextWithSymbols text={lesson.equationCaption} /></p>
        </aside>
      )}
    </div>
  );
}
