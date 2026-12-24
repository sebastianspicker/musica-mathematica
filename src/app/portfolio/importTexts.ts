import type { FileIssue, ImportRejection } from "../../learning/portfolio/import";

export const count = (number: number, noun: string): string => `${number} ${noun}${number === 1 ? "" : "s"}`;

export const rejectionTexts: Readonly<Record<ImportRejection | "unreadable", string>> = {
  empty: "This file is empty.",
  "too-large": "This file is too large. A portfolio can be at most 8 MB.",
  unreadable: "The file could not be read. Try choosing it again.",
  "not-json": "This file is not a Musica Mathematica portfolio. Choose the .json file you got from \"Export portfolio\".",
  "not-a-portfolio": "This file is not a Musica Mathematica portfolio. Choose the .json file you got from \"Export portfolio\".",
  "newer-version": "This file was made by a newer version of Musica Mathematica. Reload this page and try again.",
  "old-record-unreadable": "This older file could not be converted. Nothing was changed.",
  "no-lessons": "This file has no started lessons. Nothing was changed.",
  "nothing-readable": "The lessons in this file cannot be opened by this version. Nothing was changed. Keep the file.",
};

export const importTexts = {
  noCopy: "There is no kept copy in this browser.",
  copyUnreadable: "The kept copy could not be opened. You can still download it.",
  demo: "Imports into the demo portfolio. Your ordinary portfolio is not changed.",
  oldRecord: (title: string) => `From the older Ensemble Coupling Lab. It becomes the lesson ${title}.`,
  allHere: "Everything in this file is already here.",
  listChanged: "Another tab saved work, so this list was updated.",
  copyNeeded: (lessons: number) => `Your current version of ${count(lessons, "lesson")} will be replaced and could not be kept in this browser. Download it first.`,
  "too-large": "Together this is more than this browser can keep. Select fewer lessons.",
  "save-failed": "This browser could not save the import. Nothing was changed.",
  imported: (lessons: number, copyKept: boolean) =>
    `Imported ${count(lessons, "lesson")}.${copyKept ? " Your earlier version was kept in this browser until you clear local work." : ""}`,
  importedWithoutStorage: "Imported for this visit only. This browser is not saving your work. Export it before you close this page.",
  importedWhileBlocked: "Imported for this visit only. Saving is off because stored data could not be opened. Download the original data first, then clear local work, then import again.",
} as const;

export function issueText(issue: FileIssue, lessonTitle: (labId: string, lessonId: string) => string): string {
  const one = issue.count === 1;
  switch (issue.kind) {
    case "unknown-lesson": return `${count(issue.count, "lesson")} in this file ${one ? "is" : "are"} not part of this version and will be left out. Keep the file.`;
    case "unreadable-lesson": return `${count(issue.count, "lesson")} in this file ${one ? "is" : "are"} damaged and will be left out.`;
    case "fewer-runs": return `${lessonTitle(issue.labId, issue.lessonId)}: ${count(issue.count, "run")} cannot be opened by this version or ${one ? "is" : "are"} above the limit of 12 and will be left out.`;
    case "left-out-details": return `${lessonTitle(issue.labId, issue.lessonId)}: some details cannot be opened by this version and will be left out. Keep the file.`;
    case "shortened-text": return `${lessonTitle(issue.labId, issue.lessonId)}: ${one ? "a text is" : `${issue.count} texts are`} longer than 16,384 characters and will be shortened.`;
  }
}
