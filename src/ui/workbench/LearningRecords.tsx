import type { ReactElement } from "react";
import type { LessonDefinition } from "../../curriculum/contracts";
import { hasWork } from "../../learning/portfolio/aggregate";
import type { PortfolioPersistenceStatus } from "../../learning/portfolio/repository";
import { attemptKey, type LessonAttemptV2 } from "../../learning/portfolio/schema";
import { InterfaceIcon } from "../Icon";
import { isPlainClick, StageProgress } from "./CurriculumRail";

type LearningRecordsProps = Readonly<{
  lessons: readonly LessonDefinition[];
  attempts: Readonly<Record<string, LessonAttemptV2>>;
  lessonHref: (lesson: LessonDefinition) => string;
  onNavigate: (lesson: LessonDefinition) => void;
}>;

/** Lessons with work in them: unfinished ones first, each group with the latest on top. */
export function LearningRecords({ attempts, lessonHref, lessons, onNavigate }: LearningRecordsProps): ReactElement {
  const started = lessons
    .flatMap((lesson) => {
      const attempt = attempts[attemptKey(lesson.domainId, lesson.id)];
      return attempt && hasWork(attempt) ? [{ lesson, attempt }] : [];
    })
    .sort((left, right) => Number(left.attempt.stage === "debrief") - Number(right.attempt.stage === "debrief") || right.attempt.updatedAt.localeCompare(left.attempt.updatedAt));
  if (started.length === 0) return <p className="mm-lead">Nothing started yet. Choose a lesson and begin with a prediction.</p>;
  return (
    <ul className="mm-records">
      {started.map(({ lesson, attempt }) => (
        <li key={attemptKey(lesson.domainId, lesson.id)}>
          <a href={lessonHref(lesson)} onClick={(event) => { if (isPlainClick(event)) onNavigate(lesson); }}>{lesson.title}</a>
          <StageProgress stage={attempt.stage} />
          <span>{attempt.trials.length} recorded {attempt.trials.length === 1 ? "run" : "runs"}</span>
          {attempt.prediction ? <p className="mm-written">{attempt.prediction}</p> : null}
        </li>
      ))}
    </ul>
  );
}

const statusLabels: Readonly<Record<PortfolioPersistenceStatus, string>> = {
  saved: "Saved in this browser",
  "not-needed": "Nothing to save yet",
  disabled: "Automatic saving is off",
  failed: "Not saved",
  unavailable: "This browser is not saving your work",
};

export const isStorageProblem = (status: PortfolioPersistenceStatus): boolean => status !== "saved" && status !== "not-needed";

export function PortfolioStatus({ status, demoMode }: Readonly<{ status: PortfolioPersistenceStatus; demoMode: boolean }>): ReactElement {
  return (
    <span className={`mm-status${isStorageProblem(status) ? " mm-status--problem" : ""}`}>
      <InterfaceIcon name={isStorageProblem(status) ? "warning" : "check"} />{statusLabels[status]}{demoMode ? ", demo data only" : ""}
    </span>
  );
}
