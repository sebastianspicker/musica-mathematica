import { describe, expect, it } from "vitest";
import { createDrafts } from "./drafts";

function memory(entries: Record<string, string> = {}) {
  const values = new Map(Object.entries(entries));
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

describe("drafts", () => {
  it("brings an unfinished answer back after a reload and forgets it once it is empty", () => {
    const storage = memory();
    createDrafts(storage, "portfolio").write("phase:one", "explanation", "Half a thought\nand a second line");
    const reloaded = createDrafts(storage, "portfolio");
    expect(reloaded.read("phase:one", "explanation")).toBe("Half a thought\nand a second line");
    expect(reloaded.read("phase:two", "explanation")).toBe("");
    reloaded.write("phase:one", "explanation", " ");
    expect(storage.values.size).toBe(0);
  });

  it("clears one lesson without touching a lesson whose name starts the same", () => {
    const drafts = createDrafts(memory(), "portfolio");
    drafts.write("phase:one", "note", "a");
    drafts.write("phase:one-more", "note", "b");
    drafts.clearLesson("phase:one");
    expect([drafts.read("phase:one", "note"), drafts.read("phase:one-more", "note")]).toEqual(["", "b"]);
    drafts.clearAll();
    expect(drafts.read("phase:one-more", "note")).toBe("");
  });

  it("keeps demo drafts apart and ignores a damaged or refused store", () => {
    const storage = memory({ "musicaMathematica.drafts.portfolio": "{not json" });
    createDrafts(storage, "demo").write("phase:one", "note", "demo");
    expect(createDrafts(storage, "portfolio").read("phase:one", "note")).toBe("");

    const refusing = createDrafts({ getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); }, removeItem: () => { throw new Error("no"); } }, "portfolio");
    refusing.write("phase:one", "note", "kept in memory");
    expect(refusing.read("phase:one", "note")).toBe("kept in memory");
    expect(createDrafts(undefined, "portfolio").read("a", "b")).toBe("");
  });
});
