import { useEffect, useRef, type ReactElement } from "react";
import type { LessonChange } from "../../learning/portfolio/import";
import type { LessonStage } from "../../learning/stages";

/** An older record holds no date. */
export type ImportSide = Readonly<{ stage: LessonStage; runs: number; updatedAt?: string }>;

export type ImportRow = Readonly<{
  key: string;
  title: string;
  kind: LessonChange["kind"];
  selected: boolean;
  incoming: ImportSide;
  /** The version here, when there is one with work in it. */
  current?: ImportSide;
}>;

export type ImportPreviewView = Readonly<{
  rows: readonly ImportRow[];
  /** What the learner should know before choosing. */
  notes: readonly string[];
  /** What the file holds that cannot be taken over. */
  issues: readonly string[];
  /** Lessons with work here that the file does not contain. */
  otherLessons: number;
  /** Why the last attempt did not import, or that the list has changed. */
  message: string | null;
  /** Whether the replaced version must first be saved as a file, and how far that is. */
  currentDownload: "not-needed" | "needed" | "started" | "confirmed";
}>;

export type ImportPreviewProps = ImportPreviewView & Readonly<{
  onToggleLesson: (key: string) => void;
  onDownloadCurrent: () => void;
  onFileKeptChange: (kept: boolean) => void;
  onConfirm: () => void;
  onCancel: () => void;
}>;

/** The list of lessons in a chosen file; nothing is taken over before the learner confirms. */
export function ImportPreview(props: ImportPreviewProps): ReactElement {
  const selected = props.rows.filter((row) => row.selected);
  const downloadRef = useRef<HTMLButtonElement>(null);
  // The import button has just switched itself off; the way on is the download.
  useEffect(() => { if (props.currentDownload === "needed") downloadRef.current?.focus(); }, [props.currentDownload]);
  const downloadFirst = props.currentDownload !== "not-needed" && selected.some((row) => row.kind === "conflict");
  const canImport = selected.length > 0 && (!downloadFirst || props.currentDownload === "confirmed");
  return <div className="mm-import">
    {props.notes.map((note) => <p key={note}>{note}</p>)}
    <div role="status">{props.message ? <p>{props.message}</p> : null}</div>
    <ul>{props.rows.map((row) => <li className="mm-import__row" key={row.key}>
      {row.kind === "same" ? <p>{row.title}: already here.</p> : <label>
        <input type="checkbox" checked={row.selected} onChange={() => props.onToggleLesson(row.key)} />
        {" "}{row.title}
      </label>}
      {row.kind === "same" ? null : <>
        <p className="mm-import__side">In the file: {sideText(row.incoming)}</p>
        {row.current ? <p className="mm-import__side">Here: {sideText(row.current)}</p> : null}
        {row.kind === "conflict" && row.selected ? <p>Replaces your version here, with any unfinished answer in it.</p> : null}
      </>}
    </li>)}</ul>
    {props.issues.length > 0 ? <ul className="mm-import__issues">{props.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul> : null}
    {props.otherLessons > 0 ? <p>{props.otherLessons === 1
      ? "1 lesson that is only in this browser stays as it is."
      : `${props.otherLessons} lessons that are only in this browser stay as they are.`}</p> : null}
    {downloadFirst && props.currentDownload !== "needed" ? <label>
      <input type="checkbox" checked={props.currentDownload === "confirmed"} onChange={(event) => props.onFileKeptChange(event.target.checked)} />
      {" "}I have the file
    </label> : null}
    <div className="mm-import__actions">
      {downloadFirst ? <button className="mm-secondary-action" ref={downloadRef} type="button" onClick={props.onDownloadCurrent}>Download current version</button> : null}
      <button className="mm-primary-action" type="button" disabled={!canImport} onClick={props.onConfirm}>Import</button>
      <button className="mm-secondary-action" type="button" onClick={props.onCancel}>Cancel</button>
    </div>
  </div>;
}

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

function sideText({ stage, runs, updatedAt }: ImportSide): string {
  return `${stage.charAt(0).toUpperCase()}${stage.slice(1)}, ${runs} ${runs === 1 ? "run" : "runs"}${updatedAt ? `, last changed ${dateFormat.format(new Date(updatedAt))}` : ""}`;
}
