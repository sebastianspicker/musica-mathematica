/** Keeps unfinished answers of this tab, so that visiting another lesson or reloading does not lose them. */
import { maximumResponseCodePoints, type StoragePort } from "../../learning/portfolio/schema";

export type Drafts = Readonly<{
  read: (lessonKey: string, field: string) => string;
  write: (lessonKey: string, field: string, text: string) => void;
  clearLesson: (lessonKey: string) => void;
  clearAll: () => void;
}>;

const storageKey = "musicaMathematica.drafts";

export function createDrafts(storage: StoragePort | undefined, scope: "portfolio" | "demo"): Drafts {
  const key = `${storageKey}.${scope}`;
  let drafts = load();

  function load(): Record<string, string> {
    try {
      const stored: unknown = JSON.parse(storage?.getItem(key) ?? "{}");
      if (typeof stored !== "object" || stored === null) return {};
      return Object.fromEntries(Object.entries(stored).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
    } catch {
      return {};
    }
  }

  function keep(next: Record<string, string>): void {
    drafts = next;
    try {
      if (Object.keys(next).length === 0) storage?.removeItem(key);
      else storage?.setItem(key, JSON.stringify(next));
    } catch {
      // The text stays in memory for as long as the page is open.
    }
  }

  return {
    read: (lessonKey, field) => drafts[`${lessonKey}/${field}`] ?? "",
    write: (lessonKey, field, text) => {
      const name = `${lessonKey}/${field}`;
      const others = Object.entries(drafts).filter(([key]) => key !== name);
      keep(Object.fromEntries(text.trim() === "" ? others : [...others, [name, text.slice(0, maximumResponseCodePoints * 2)]]));
    },
    clearLesson: (lessonKey) => { keep(Object.fromEntries(Object.entries(drafts).filter(([name]) => !name.startsWith(`${lessonKey}/`)))); },
    clearAll: () => { keep({}); },
  };
}
