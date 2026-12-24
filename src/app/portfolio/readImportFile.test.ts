import { describe, expect, it, vi } from "vitest";
import { maximumRawPortfolioJsonBytes } from "../../learning/portfolio/schema";
import { readImportFile } from "./readImportFile";

describe("readImportFile", () => {
  it.each([[0, "empty"], [maximumRawPortfolioJsonBytes + 1, "too-large"]])("refuses %i bytes without reading", async (size, status) => {
    const text = vi.fn(() => Promise.resolve("{}"));
    expect(await readImportFile({ size, text })).toEqual({ status });
    expect(text).not.toHaveBeenCalled();
  });

  it("reads a file up to the limit and reports one the browser cannot read", async () => {
    expect(await readImportFile({ size: maximumRawPortfolioJsonBytes, text: () => Promise.resolve("{}") })).toEqual({ status: "read", raw: "{}" });
    expect(await readImportFile({ size: 2, text: () => Promise.reject(new Error("gone")) })).toEqual({ status: "unreadable" });
  });
});
