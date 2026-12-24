import { describe, expect, it } from "vitest";
import { ESLint } from "eslint";

const linter = new ESLint();
// Type-aware rules need a file of the TypeScript program, so probes for app and audio/browser borrow a real path.
const appProbe = "src/app/App.tsx";
const browserProbe = "src/audio/browser/fileInput.ts";
const probePath = (layer: string) => (
  layer === "app" ? appProbe : layer === "audio/browser" ? browserProbe : `src/${layer}/boundaryProbe.ts`
);
const portable = ["shared", "curriculum", "learning", "domains/ensemble-dynamics", "audio/analysis", "audio/protocol", "ui"];
async function ruleIds(code: string, filePath: string) {
  const [result] = await linter.lintText(code, { filePath });
  return result.messages.map((message) => message.ruleId);
}

// The first lint loads the full flat config and parsers; allow for a cold start under parallel test load.
describe("architecture lint enforcement", { timeout: 30_000 }, () => {
  it.each(portable)("blocks browser globals in %s", async (layer) => {
    for (const access of ["window.localStorage", "document.body", "navigator.mediaDevices", "globalThis.fetch", "self.location", "fetch('/')"]) {
      expect(await ruleIds(`export const value = ${access};`, `src/${layer}/boundaryProbe.ts`)).toContain("no-restricted-globals");
    }
  });
  it.each(portable)("blocks the extended browser-global denylist in %s", async (layer) => {
    for (const access of [
      "addEventListener('x', () => {})", "removeEventListener('x', () => {})", "dispatchEvent(new Event('x'))",
      "performance.now()", "crypto.randomUUID()", "new Blob([])", "URL.createObjectURL(x)", "scrollTo(0, 0)",
      "queueMicrotask(() => {})", "postMessage(1)", "new ResizeObserver(() => {})", "new IntersectionObserver(() => {})",
      "new MutationObserver(() => {})", "requestIdleCallback(() => {})", "alert('x')", "confirm('x')", "prompt('x')",
    ]) {
      expect(await ruleIds(`export const value = ${access};`, `src/${layer}/boundaryProbe.ts`), access).toContain("no-restricted-globals");
    }
  });
  it("allows timing only in the analysis benchmark and type-only URL references", async () => {
    expect(await ruleIds("export const value = performance.now();", "src/audio/analysis/probe.performance.bench.ts")).toEqual([]);
    expect(await ruleIds("export const value = performance.now();", "src/audio/analysis/boundaryProbe.ts")).toContain("no-restricted-globals");
    expect(await ruleIds("export type Link = URL;", "src/ui/boundaryProbe.ts")).toEqual([]);
  });
  it.each(portable)("blocks browser adapter imports in %s", async (layer) => {
    expect(await ruleIds('import { value } from "../../audio/browser/nested/adapter"; export { value };', `src/${layer}/boundaryProbe.ts`)).toContain("no-restricted-imports");
  });
  it.each(["app", "audio/browser"])("allows browser adapters in %s", async (layer) => {
    expect(await ruleIds("export const value = window.localStorage;", probePath(layer))).toEqual([]);
  });
  it("allows shadowed window data and portable numeric utilities", async () => {
    expect(await ruleIds("export function sum(window: number[]) { return window.reduce((a, b) => a + b, 0); }", "src/audio/analysis/boundaryProbe.ts")).toEqual([]);
  });
  it("allows type-only curriculum contracts in UI", async () => {
    expect(await ruleIds('import type { FactorValue } from "../../curriculum/contracts"; export type Value = FactorValue;', "src/ui/workbench/boundaryProbe.ts")).toEqual([]);
  });
  it("blocks React in portable models and domain calculations in UI", async () => {
    expect(await ruleIds('import { useState } from "react"; export { useState };', "src/domains/ensemble-dynamics/boundaryProbe.ts")).toContain("no-restricted-imports");
    expect(await ruleIds('import { simulateEnsemble } from "../../domains/ensemble-dynamics/model"; export { simulateEnsemble };', "src/ui/workbench/boundaryProbe.ts")).toContain("no-restricted-imports");
  });
  it("keeps app modules off domains and shared utilities off curriculum", async () => {
    expect(await ruleIds('import { value } from "../domains/pitch-tuning/lessons"; export { value };', appProbe)).toContain("no-restricted-imports");
    expect(await ruleIds('import { value } from "../curriculum/registry"; export { value };', appProbe)).toEqual([]);
    expect(await ruleIds('import type { FactorValue } from "../../curriculum/contracts"; export type Value = FactorValue;', "src/shared/numeric/boundaryProbe.ts")).toContain("no-restricted-imports");
  });
  it("keeps domains and domain support off the curriculum catalog composition root", async () => {
    const catalogImport = 'import { curriculumRegistry } from "../../curriculum/catalog"; export { curriculumRegistry };';
    expect(await ruleIds(catalogImport, "src/domains/pitch-tuning/boundaryProbe.ts")).toContain("no-restricted-imports");
    expect(await ruleIds(catalogImport, "src/domains/support/boundaryProbe.ts")).toContain("no-restricted-imports");
    expect(await ruleIds('import { createCurriculumRegistry } from "../../curriculum/registry"; export { createCurriculumRegistry };', "src/domains/pitch-tuning/boundaryProbe.ts")).toEqual([]);
  });
  it("blocks a domain importing another domain", async () => {
    expect(await ruleIds('import { value } from "../rhythm-meter/lessons"; export { value };', "src/domains/pitch-tuning/boundaryProbe.ts")).toContain("no-restricted-imports");
  });
  it("blocks learning modules importing domains and the curriculum catalog", async () => {
    expect(await ruleIds('import { value } from "../domains/pitch-tuning/lessons"; export { value };', "src/learning/boundaryProbe.ts")).toContain("no-restricted-imports");
    expect(await ruleIds('import { value } from "../curriculum/catalog"; export { value };', "src/learning/boundaryProbe.ts")).toContain("no-restricted-imports");
  });
  it("blocks browser audio adapters importing the app layer", async () => {
    expect(await ruleIds('import { value } from "../../app/portfolio/browserStorage"; export { value };', browserProbe)).toContain("no-restricted-imports");
  });
  it.each(["audio/analysis", "audio/protocol"])("blocks sibling-relative browser adapter imports in %s", async (layer) => {
    expect(await ruleIds('import { value } from "../browser/capture"; export { value };', `src/${layer}/boundaryProbe.ts`)).toContain("no-restricted-imports");
    expect(await ruleIds('import { value } from "../browser"; export { value };', `src/${layer}/boundaryProbe.ts`)).toContain("no-restricted-imports");
  });
  it("allows the curriculum catalog to compose domains", async () => {
    expect(await ruleIds('import { value } from "../domains/pitch-tuning/lessons"; export { value };', "src/curriculum/catalog.ts")).toEqual([]);
  });
  it("keeps test helpers out of production code but allows them in tests", async () => {
    const helperImport = 'import { testCurriculum } from "./curriculumFixture.test-helper"; export { testCurriculum };';
    expect(await ruleIds(helperImport, "src/learning/portfolio/boundaryProbe.ts")).toContain("no-restricted-imports");
    expect(await ruleIds(helperImport, appProbe)).toContain("no-restricted-imports");
    expect(await ruleIds(helperImport, "src/learning/portfolio/boundaryProbe.test.ts")).toEqual([]);
    expect(await ruleIds(helperImport, "src/learning/portfolio/other.test-helper.ts")).toEqual([]);
  });
  it("keeps legacy migration independent of inquiry and curriculum evidence", async () => {
    expect(await ruleIds('import { value } from "../../inquiry/comparison"; export { value };', "src/learning/portfolio/legacy/boundaryProbe.ts")).toContain("no-restricted-imports");
    expect(await ruleIds('import { value } from "../../../curriculum/evidence"; export { value };', "src/learning/portfolio/legacy/boundaryProbe.ts")).toContain("no-restricted-imports");
  });
  it.each(portable)("blocks dynamic imports and import types in %s", async (layer) => {
    for (const code of ['export const value = import("../../app/App");', 'export type Value = typeof import("../../app/App");']) {
      expect(await ruleIds(code, `src/${layer}/boundaryProbe.ts`), code).toContain("no-restricted-syntax");
    }
  });
  it.each(["app", "audio/browser"])("allows dynamic imports in %s", async (layer) => {
    expect(await ruleIds('export const load = () => import("./other");', probePath(layer))).toEqual([]);
  });
  it.each(["audio/analysis", "audio/protocol", "audio/browser"])("keeps %s off the curriculum", async (layer) => {
    expect(await ruleIds('import { value } from "../../curriculum/registry"; export { value };', probePath(layer))).toContain("no-restricted-imports");
  });
  it("keeps browser audio adapters off React and analysis off the protocol", async () => {
    expect(await ruleIds('import { useState } from "react"; export { useState };', browserProbe)).toContain("no-restricted-imports");
    for (const specifier of ["../protocol/messages", "../protocol", "../../audio/protocol/messages"]) {
      expect(await ruleIds(`import { value } from "${specifier}"; export { value };`, "src/audio/analysis/boundaryProbe.ts"), specifier).toContain("no-restricted-imports");
    }
  });
  it("keeps domains off curriculum evidence and entry files off domains", async () => {
    expect(await ruleIds('import { value } from "../../curriculum/evidence"; export { value };', "src/domains/pitch-tuning/boundaryProbe.ts")).toContain("no-restricted-imports");
    expect(await ruleIds('import { value } from "./domains/pitch-tuning/lessons"; export { value };', "src/boundaryProbe.ts")).toContain("no-restricted-imports");
  });
  it("bounds a domain folder that has no block of its own", async () => {
    expect(await ruleIds('import { value } from "../../app/App"; export { value };', "src/domains/unlisted/boundaryProbe.ts")).toContain("no-restricted-imports");
  });
  it.each(["domains/pitch-tuning", "domains/support", "shared/numeric", "audio/analysis"])("keeps %s deterministic", async (layer) => {
    const path = `src/${layer}/boundaryProbe.ts`;
    for (const access of ["Math.random()", "Date.now()", "performance.now()"]) {
      expect(await ruleIds(`export const value = ${access};`, path), access).toContain("no-restricted-properties");
    }
    expect(await ruleIds("export const value = new Date();", path)).toContain("no-restricted-syntax");
    expect(await ruleIds("export const value = new Date(0);", path)).toEqual([]);
  });
  it.each(["app", "audio/browser"])("blocks dropped and misused promises in %s", async (layer) => {
    const task = "const task = async () => {};";
    expect(await ruleIds(`${task} export function run() { task(); }`, probePath(layer))).toContain("@typescript-eslint/no-floating-promises");
    expect(await ruleIds(`${task} export function run() { [1].forEach(task); }`, probePath(layer))).toContain("@typescript-eslint/no-misused-promises");
  });
  it("enforces hooks order and dependencies", async () => {
    expect(await ruleIds('import { useState } from "react"; export function View({ enabled }: { enabled: boolean }) { if (enabled) useState(0); return null; }', appProbe)).toContain("react-hooks/rules-of-hooks");
    expect(await ruleIds('import { useEffect } from "react"; export function View({ value }: { value: string }) { useEffect(() => { document.title = value; }, []); return null; }', appProbe)).toContain("react-hooks/exhaustive-deps");
  });
});
