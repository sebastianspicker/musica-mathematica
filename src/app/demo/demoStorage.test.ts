import { describe, expect, it } from "vitest";
import { curriculumRegistry } from "../../curriculum/catalog";
import { clearPortfolio } from "../../learning/portfolio/repository";
import {
  legacyPortfolioStorageKey,
  portfolioBackupStorageKey,
  portfolioStorageKey,
  type StoragePort,
} from "../../learning/portfolio/schema";
import {
  createDemoStorage,
  demoPortfolioStorageKey,
} from "./demoStorage";

describe("demo storage key", () => {
  it("pins the isolated demo namespace literal", () => {
    expect(demoPortfolioStorageKey).toBe("musicaMathematica.demo.learning.v2");
  });
});

describe("createDemoStorage", () => {
  it("seeds and persists only through the demo namespace", () => {
    const values = new Map<string, string>([
      [portfolioStorageKey, "ordinary portfolio"],
      [legacyPortfolioStorageKey, "legacy portfolio"],
    ]);
    const storage = createDemoStorage(curriculumRegistry, mapStorage(values));
    const seed = storage.getItem(portfolioStorageKey);

    expect(seed).toContain('"stage":"compare"');
    expect(storage.getItem(legacyPortfolioStorageKey)).toBeNull();
    storage.setItem(portfolioStorageKey, "updated demo");
    expect(values.get(demoPortfolioStorageKey)).toBe("updated demo");
    expect(values.get(portfolioStorageKey)).toBe("ordinary portfolio");
    expect(values.get(legacyPortfolioStorageKey)).toBe("legacy portfolio");
  });

  it("restores the deterministic seed after demo data is cleared", () => {
    const values = new Map<string, string>();
    const storage = createDemoStorage(curriculumRegistry, mapStorage(values));
    storage.setItem(portfolioStorageKey, "changed demo");
    storage.removeItem(portfolioStorageKey);

    expect(values.has(demoPortfolioStorageKey)).toBe(false);
    expect(storage.getItem(portfolioStorageKey)).toContain('"stage":"compare"');
  });

  it("does not undo another tab's reset with a value this tab stored earlier", () => {
    const values = new Map<string, string>();
    const tabA = createDemoStorage(curriculumRegistry, mapStorage(values));
    const tabB = createDemoStorage(curriculumRegistry, mapStorage(values));
    tabB.setItem(portfolioStorageKey, "tab B demo");
    tabA.removeItem(portfolioStorageKey);

    expect(tabB.getItem(portfolioStorageKey)).toContain('"stage":"compare"');
  });

  it("never reads a value that could not be written as if it were stored", () => {
    const values = new Map([[demoPortfolioStorageKey, "old"]]);
    const storage = createDemoStorage(curriculumRegistry, { ...mapStorage(values), setItem: () => { throw new Error("quota"); } });
    expect(() => storage.setItem(portfolioStorageKey, "new")).toThrow("quota");
    expect(storage.getItem(portfolioStorageKey)).toBe("old");
  });

  it("keeps its own copy slot and removes it with a reset", () => {
    const values = new Map([[portfolioStorageKey, "ordinary"], [portfolioBackupStorageKey, "ordinary copy"]]);
    const storage = createDemoStorage(curriculumRegistry, mapStorage(values));
    expect(storage.getItem(portfolioBackupStorageKey)).toBeNull();
    storage.setItem(portfolioStorageKey, "demo");
    storage.setItem(portfolioBackupStorageKey, "demo copy");
    expect(storage.getItem(portfolioBackupStorageKey)).toBe("demo copy");
    expect(values.get("musicaMathematica.demo.learning.v2.backup")).toBe("demo copy");

    expect(clearPortfolio(storage)).toBe("cleared");
    expect(Object.fromEntries(values)).toEqual({ [portfolioStorageKey]: "ordinary", [portfolioBackupStorageKey]: "ordinary copy" });
  });

  it("can be reset without any browser storage", () => {
    const storage = createDemoStorage(curriculumRegistry, undefined);
    expect(() => storage.setItem(portfolioStorageKey, "changed demo")).toThrow("unavailable");
    expect(clearPortfolio(storage)).toBe("cleared");
    expect(storage.getItem(portfolioStorageKey)).toContain('"stage":"compare"');
  });

  it("reports backing write failures and still offers the example", () => {
    const storage = createDemoStorage(curriculumRegistry, {
      getItem: () => null,
      setItem: () => { throw new Error("quota"); },
      removeItem: () => { throw new Error("blocked"); },
    });

    expect(() => storage.setItem(portfolioStorageKey, "changed demo")).toThrow("quota");
    expect(storage.getItem(portfolioStorageKey)).toContain('"stage":"compare"');
    expect(() => storage.removeItem(portfolioStorageKey)).toThrow("blocked");
  });
});

function mapStorage(values: Map<string, string>): StoragePort {
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); },
  };
}
