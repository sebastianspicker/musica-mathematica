import type { ReactElement } from "react";

export function LessonErrorFallback({ lessonTitle, onRestart, onRetry }: Readonly<{ lessonTitle: string; onRestart: () => void; onRetry: () => void }>): ReactElement {
  return (
    <section aria-label={`${lessonTitle} workbench`} className="mm-workbench">
      <div id="mm-current-task" tabIndex={-1}><h1>{lessonTitle}</h1></div>
      <div className="mm-failure">
        <div role="alert">
          <h2 id="mm-stage-heading" tabIndex={-1}>This lesson could not be displayed</h2>
          <p>Your saved runs and answers are unchanged. Try again with the default settings, or choose another lesson.</p>
        </div>
        <div className="mm-confirm__actions">
          <button className="mm-primary-action" onClick={onRetry} type="button">Try again with default settings</button>
          <button className="mm-secondary-action" onClick={onRestart} type="button">Restart this lesson</button>
        </div>
      </div>
    </section>
  );
}
