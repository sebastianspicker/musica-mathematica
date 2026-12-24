import { useEffect, useRef, type ChangeEvent, type ReactElement, type RefObject } from "react";
import type { LessonDefinition } from "../curriculum/contracts";
import { ImportPreview } from "../ui/workbench/ImportPreview";
import { LearningRecords, PortfolioStatus } from "../ui/workbench/LearningRecords";
import type { PortfolioController } from "./portfolio/usePortfolio";
import { lessonRoute } from "./routing/hashRoute";

export type LearningDialogProps = Readonly<{
  demoMode: boolean;
  dialogRef: RefObject<HTMLDialogElement | null>;
  lessons: readonly LessonDefinition[];
  portfolio: PortfolioController;
  onClear: () => void;
  /** Receives the keys of the lessons whose version here was replaced. */
  onImported: (lessonKeys: readonly string[]) => void;
  onNavigate: (lesson: LessonDefinition) => void;
}>;

export function LearningDialog({ demoMode, dialogRef, lessons, onClear, onImported, onNavigate, portfolio }: LearningDialogProps): ReactElement {
  const { importState, originals } = portfolio;
  return (
    <dialog aria-labelledby="mm-learning-heading" className="mm-sheet" id="mm-learning-dialog" onClose={portfolio.cancelImport} ref={dialogRef}>
      <div className="mm-sheet__head"><h2 id="mm-learning-heading" tabIndex={-1}>My learning</h2><button aria-label="Close my learning" className="mm-secondary-action" onClick={() => { dialogRef.current?.close(); }} type="button">Close</button></div>
      <div className="mm-sheet__tools">
        <button className="mm-secondary-action" onClick={portfolio.exportPortfolio} type="button">Export portfolio</button>
        <ImportFile onChoose={(file) => { void portfolio.chooseImportFile(file); }} />
        {originals.backup ? <button className="mm-secondary-action" onClick={portfolio.openBackup} type="button">Open the kept copy</button> : null}
        {originals.backup ? <button className="mm-secondary-action" onClick={() => { portfolio.downloadOriginal("backup"); }} type="button">Download the kept copy</button> : null}
        {originals.current ? <button className="mm-secondary-action" onClick={() => { portfolio.downloadOriginal("current"); }} type="button">Download original data</button> : null}
        {originals.older ? <button className="mm-secondary-action" onClick={() => { portfolio.downloadOriginal("older"); }} type="button">Download older data</button> : null}
        <button className="mm-text-action" onClick={onClear} type="button">{demoMode ? "Reset demo data" : "Clear local work"}</button>
      </div>
      <div role="status">{portfolio.persistenceMessage ? <p className="mm-notice">{portfolio.persistenceMessage}</p> : null}</div>
      <div role="status">
        {importState.status === "reading" ? <p>Reading the file…</p> : null}
        {importState.status === "rejected" ? <p className="mm-notice">{importState.message}</p> : null}
      </div>
      {importState.status === "ready" ? (
        <section aria-labelledby="mm-import-heading" className="mm-sheet__import">
          <ImportHeading />
          <ImportPreview
            {...importState}
            onCancel={() => {
              // The button goes away with the list.
              document.getElementById("mm-learning-heading")?.focus();
              portfolio.cancelImport();
            }}
            onConfirm={() => {
              const replaced = importState.rows.filter((row) => row.selected && row.kind === "conflict").map((row) => row.key);
              if (portfolio.confirmImport()) onImported(replaced);
            }}
            onDownloadCurrent={portfolio.downloadCurrentForImport}
            onFileKeptChange={portfolio.setImportFileKept}
            onToggleLesson={portfolio.toggleImportLesson}
          />
        </section>
      ) : (
        <LearningRecords attempts={portfolio.portfolio.attempts} lessonHref={lessonRoute} lessons={lessons} onNavigate={onNavigate} />
      )}
      <p className="mm-sheet__foot"><PortfolioStatus demoMode={demoMode} status={portfolio.persistenceStatus} /> Your record stays in this browser. Export it to keep a copy or to move it to another one.</p>
    </dialog>
  );
}

function ImportFile({ onChoose }: Readonly<{ onChoose: (file: File) => void }>): ReactElement {
  function choose(event: ChangeEvent<HTMLInputElement>): void {
    const input = event.currentTarget;
    const file = input.files?.[0];
    // Emptied, so that choosing the same file again counts as a new choice.
    if (file) onChoose(file);
    input.value = "";
  }
  return <label className="mm-secondary-action mm-file">Import portfolio<input accept=".json,application/json" onChange={choose} type="file" /></label>;
}

function ImportHeading(): ReactElement {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return <h3 id="mm-import-heading" ref={ref} tabIndex={-1}>Choose what to import</h3>;
}
