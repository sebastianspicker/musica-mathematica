import { useEffect, useRef, useState, type MouseEvent, type ReactElement } from "react";
import type { LessonDefinition } from "../curriculum/contracts";
import type { CurriculumRegistry } from "../curriculum/registry";
import { createAttemptV2, hasWork } from "../learning/portfolio/aggregate";
import { attemptKey, type StoragePort } from "../learning/portfolio/schema";
import { InterfaceIcon } from "../ui/Icon";
import { Logo } from "../ui/Logo";
import { ConfirmDialog } from "../ui/workbench/ConfirmDialog";
import { CurriculumRail } from "../ui/workbench/CurriculumRail";
import { isStorageProblem, PortfolioStatus } from "../ui/workbench/LearningRecords";
import { StageRail } from "../ui/workbench/StageRail";
import { LearningDialog } from "./LearningDialog";
import { browserStorage, tabStorage } from "./portfolio/browserStorage";
import { createDrafts } from "./portfolio/drafts";
import { usePortfolio } from "./portfolio/usePortfolio";
import { lessonByRoute, lessonRoute } from "./routing/hashRoute";
import { usePresentationMode } from "./usePresentationMode";
import { LessonWorkbenchController } from "./workbench/LessonWorkbenchController";

export type AppProps = Readonly<{
  curriculum: CurriculumRegistry;
  demoMode?: boolean;
  storageFactory?: () => StoragePort | undefined;
}>;

const unknownLink = "That link does not lead to a lesson.";

export function App({ curriculum, demoMode = false, storageFactory = browserStorage }: AppProps): ReactElement {
  const [storage] = useState<StoragePort | undefined>(() => storageFactory());
  const [drafts] = useState(() => createDrafts(tabStorage(), demoMode ? "demo" : "portfolio"));
  // Only the location at first render seeds the lesson; later changes arrive through hashchange.
  const [routedLesson] = useState(() => (typeof window === "undefined" ? undefined : lessonByRoute(window.location.hash, curriculum)));
  const portfolio = usePortfolio({ curriculum, storage, demoMode, routedLesson });
  const { attempt, lesson, persistenceMessage, persistenceStatus, selectLesson, setMessage } = portfolio;
  const [presenting, setPresenting] = usePresentationMode();
  // Part of the lesson's key: a restarted lesson must not keep the settings of the old attempt.
  const [restarts, setRestarts] = useState(0);
  const lessonsRef = useRef<HTMLDialogElement>(null);
  const learningRef = useRef<HTMLDialogElement>(null);
  const clearRef = useRef<HTMLDialogElement>(null);
  const restartRef = useRef<HTMLDialogElement>(null);
  const presentRef = useRef<HTMLButtonElement>(null);
  const focusLessonNext = useRef(false);
  const shownPresenting = useRef(presenting);
  const shownTask = useRef({ lesson, stage: attempt.stage });
  const lessons = curriculum.catalog.flatMap((domain) => domain.lessons);
  const nextLesson = lessons[lessons.indexOf(lesson) + 1];

  useEffect(() => {
    document.title = `${lesson.title} · Musica Mathematica`;
    const expected = lessonRoute(lesson);
    if (window.location.hash === expected) return;
    if (window.location.hash.length > 1) setMessage(unknownLink);
    window.history.replaceState(null, "", expected);
  }, [lesson, setMessage]);

  useEffect(() => {
    const onHashChange = (): void => {
      const next = lessonByRoute(window.location.hash, curriculum);
      if (!next) {
        setMessage(unknownLink);
        window.history.replaceState(null, "", lessonRoute(lesson));
        return;
      }
      // Going back in the browser while a dialog is open changes the page behind it.
      for (const dialog of [clearRef, restartRef, lessonsRef, learningRef]) dialog.current?.close();
      focusLessonNext.current = next !== lesson;
      selectLesson(next);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => { window.removeEventListener("hashchange", onHashChange); };
  }, [curriculum, lesson, selectLesson, setMessage]);

  // The button that switched the view is replaced by its counterpart, which would leave the focus nowhere.
  useEffect(() => {
    if (shownPresenting.current !== presenting && document.activeElement === document.body) presentRef.current?.focus();
    shownPresenting.current = presenting;
  }, [presenting]);

  // Work from elsewhere builds the lesson anew, and with it goes the element that had the focus.
  useEffect(() => { focusTaskIfLost(); }, [portfolio.generation]);

  useEffect(() => {
    if (!focusLessonNext.current) return;
    focusLessonNext.current = false;
    focusTask();
  }, [lesson]);

  useEffect(() => {
    const before = shownTask.current;
    shownTask.current = { lesson, stage: attempt.stage };
    if (before.lesson === lesson && before.stage !== attempt.stage) {
      document.getElementById("mm-stage-heading")?.focus({ preventScroll: true });
      document.getElementById("mm-current-task")?.scrollIntoView({ block: "start" });
    }
  }, [attempt.stage, lesson]);

  function navigate(next: LessonDefinition): void {
    lessonsRef.current?.close();
    learningRef.current?.close();
    // The link to the lesson that is already open changes nothing, so the move of focus is all it does.
    if (next === lesson) focusTask();
  }

  function restartLesson(): void {
    drafts.clearLesson(attemptKey(lesson.domainId, lesson.id));
    portfolio.replaceAttempt(createAttemptV2(curriculum, lesson.domainId, lesson.id));
    setRestarts((count) => count + 1);
  }

  const debriefActions = (
    <div className="mm-actions">
      {nextLesson ? <a className="mm-primary-action" href={lessonRoute(nextLesson)}>Next lesson: {nextLesson.title}</a> : null}
      <button className="mm-secondary-action" onClick={() => { lessonsRef.current?.showModal(); }} type="button">All lessons</button>
      <button className="mm-secondary-action" onClick={() => { window.print(); }} type="button">Print this record</button>
      <button className="mm-secondary-action" onClick={portfolio.exportPortfolio} type="button">Export portfolio</button>
    </div>
  );

  return (
    <div className={presenting ? "mm-app mm-app--presentation" : "mm-app"}>
      <a className="skip-link" href="#mm-current-task" onClick={skipToTask}>Skip to current task</a>
      <header className="mm-masthead">
        <Logo />
        <nav aria-label="Site">
          {presenting ? <button onClick={() => { setPresenting(false); }} ref={presentRef} type="button">Exit presentation</button> : (
            <>
              <button aria-haspopup="dialog" onClick={() => { lessonsRef.current?.showModal(); }} type="button">Lessons</button>
              <button aria-haspopup="dialog" onClick={() => { learningRef.current?.showModal(); }} type="button">My learning</button>
              <button className="mm-masthead__present" onClick={() => { setPresenting(true); }} ref={presentRef} type="button">Present</button>
            </>
          )}
          {isStorageProblem(persistenceStatus) ? <PortfolioStatus demoMode={demoMode} status={persistenceStatus} /> : null}
        </nav>
      </header>
      <main>
        <div role="status">
          {persistenceMessage ? (
            <div className="mm-message">
              <p><InterfaceIcon name="warning" />{persistenceMessage}</p>
              <button className="mm-text-action" onClick={() => { portfolio.dismissMessage(); focusTask(); }} type="button">Dismiss message</button>
            </div>
          ) : null}
        </div>
        <div className="mm-page">
          <StageRail stage={attempt.stage} />
          <LessonWorkbenchController
            attempt={attempt}
            curriculum={curriculum}
            debriefActions={debriefActions}
            drafts={drafts}
            key={`${lesson.domainId}:${lesson.id}:${portfolio.generation}:${restarts}`}
            lesson={lesson}
            onAttemptChange={portfolio.replaceAttempt}
            onPersistenceMessage={setMessage}
            onRestart={() => { restartRef.current?.showModal(); }}
            presentationMode={presenting}
          />
        </div>
      </main>
      <footer className="mm-foot">
        <PortfolioStatus demoMode={demoMode} status={persistenceStatus} />
        <span>Your record stays in this browser.</span>
      </footer>
      <dialog aria-labelledby="mm-lessons-heading" className="mm-sheet" id="mm-lessons-dialog" ref={lessonsRef}>
        <div className="mm-sheet__head"><h2 id="mm-lessons-heading">Lessons</h2><button aria-label="Close lessons" className="mm-secondary-action" onClick={() => { lessonsRef.current?.close(); }} type="button">Close</button></div>
        <CurriculumRail
          activeLesson={lesson}
          domains={curriculum.catalog}
          lessonHref={lessonRoute}
          lessonStage={(candidate) => {
            const saved = portfolio.portfolio.attempts[attemptKey(candidate.domainId, candidate.id)];
            return saved && hasWork(saved) ? saved.stage : undefined;
          }}
          onNavigate={navigate}
        />
      </dialog>
      <LearningDialog
        demoMode={demoMode}
        dialogRef={learningRef}
        lessons={lessons}
        onClear={() => { clearRef.current?.showModal(); }}
        onImported={(replaced) => {
          // An unfinished answer belongs to the attempt that was just replaced.
          replaced.forEach(drafts.clearLesson);
          learningRef.current?.close();
          focusTask();
        }}
        onNavigate={navigate}
        portfolio={portfolio}
      />
      <ConfirmDialog
        confirmLabel={demoMode ? "Reset demo data" : "Clear all local work"}
        dialogRef={clearRef}
        heading={demoMode ? "Reset the demo?" : "Clear all local work?"}
        id="mm-clear-dialog"
        keepLabel="Keep my work"
        onConfirm={() => { if (portfolio.clearAll()) drafts.clearAll(); }}
      >
        <p>{demoMode
          ? "The demo goes back to its two example runs. Your ordinary portfolio is separate and stays as it is."
          : "Every prediction, run and answer in this browser is removed, and so is the kept copy. Files you exported stay where they are."}</p>
      </ConfirmDialog>
      <ConfirmDialog
        confirmLabel="Restart lesson"
        dialogRef={restartRef}
        heading="Restart this lesson?"
        id="mm-restart-dialog"
        keepLabel="Keep my work"
        onClose={focusTaskIfLost}
        onConfirm={restartLesson}
      >
        <p>The prediction, runs and answers of {lesson.title} are removed. Other lessons stay as they are. To keep a copy, export your portfolio first.</p>
      </ConfirmDialog>
    </div>
  );
}

function focusTask(): void {
  document.getElementById("mm-current-task")?.focus();
}

/** The element that had the focus may be gone after a dialog or a replaced lesson; until the next frame, a button in a
 *  dialog that has just closed still counts as focused. */
function focusTaskIfLost(): void {
  const focused = document.activeElement;
  if (!focused || focused === document.body || focused.getClientRects().length === 0) focusTask();
}

/** Moves the focus without a new entry in the browser history. */
function skipToTask(event: MouseEvent<HTMLAnchorElement>): void {
  event.preventDefault();
  focusTask();
}
