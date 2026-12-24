import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { legacyPortfolioStorageKey, portfolioBackupStorageKey, portfolioStorageKey } from "../learning/portfolio/schema";
import { RootErrorBoundary } from "./RootErrorBoundary";

function memoryStorage(entries: Record<string, string>) {
  const values = new Map(Object.entries(entries));
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

function failedBoundary(props: ConstructorParameters<typeof RootErrorBoundary>[0]) {
  const boundary = new RootErrorBoundary(props);
  boundary.state = { ...boundary.state, ...RootErrorBoundary.getDerivedStateFromError() };
  return boundary;
}

describe("root error boundary", () => {
  it("offers download and clear without touching saved data", () => {
    const storage = memoryStorage({ [portfolioStorageKey]: "{\"version\":2}" });
    const markup = renderToStaticMarkup(<>{failedBoundary({ children: null, storage }).render()}</>);

    expect(markup).toContain("could not start");
    expect(markup).toContain("Download saved data");
    expect(markup).toContain("Clear local work and reload");
    expect(storage.values.get(portfolioStorageKey)).toBe("{\"version\":2}");
  });

  it("clears saved work and this tab's unfinished answers only after confirmation", () => {
    const storage = memoryStorage({ [portfolioStorageKey]: "{}", [portfolioBackupStorageKey]: "{}" });
    const draftStorage = memoryStorage({ "musicaMathematica.drafts.portfolio": "{\"a/prediction\":\"Half a thought\"}", "musicaMathematica.drafts.demo": "{}" });
    const reload = vi.fn();

    failedBoundary({ children: null, storage, confirmClear: () => false, draftStorage, reload }).clearAndReload();
    expect(storage.values.size).toBe(2);
    expect(draftStorage.values.size).toBe(2);
    expect(reload).not.toHaveBeenCalled();

    failedBoundary({ children: null, storage, confirmClear: () => true, draftStorage, reload }).clearAndReload();
    expect(storage.values.size).toBe(0);
    expect([...draftStorage.values.keys()]).toEqual(["musicaMathematica.drafts.demo"]);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("offers the older record and the kept copy for download, in the words of what is there", () => {
    const storage = memoryStorage({ [legacyPortfolioStorageKey]: "{\"old\":1}", [portfolioBackupStorageKey]: "{\"copy\":1}" });
    const download = vi.fn();
    const boundary = failedBoundary({ children: null, storage, download });
    const markup = renderToStaticMarkup(<>{boundary.render()}</>);
    expect(markup).toContain("Download saved data");
    expect(markup).toContain("Download the kept copy");
    boundary.downloadStored("current");
    boundary.downloadStored("backup");
    expect(download.mock.calls.map(([json]) => json)).toEqual(["{\"old\":1}", "{\"copy\":1}"]);

    const empty = renderToStaticMarkup(<>{failedBoundary({ children: null, storage: memoryStorage({}) }).render()}</>);
    expect(empty).not.toContain("ownload");
    expect(empty).toContain("Reload");
  });

  it("lets the demo be reset, and always offers a reload", () => {
    const demo = renderToStaticMarkup(<>{failedBoundary({ children: null, storage: memoryStorage({}), demoMode: true }).render()}</>);
    expect(demo).toContain("Reset demo data and reload");
    const blocked = renderToStaticMarkup(<>{failedBoundary({ children: null, storage: undefined }).render()}</>);
    expect(blocked).toContain("Reload");
    expect(blocked).not.toContain("Clear");
  });

  it("does not reload when the saved work could not be removed", () => {
    const storage = { ...memoryStorage({ [portfolioStorageKey]: "{}" }), removeItem: () => { throw new Error("no"); } };
    const reload = vi.fn();
    const boundary = failedBoundary({ children: null, storage, confirmClear: () => true, reload });
    boundary.setState = vi.fn();
    boundary.clearAndReload();
    expect(reload).not.toHaveBeenCalled();
    expect(boundary.setState).toHaveBeenCalledWith({ clearFailed: true });
  });
});
