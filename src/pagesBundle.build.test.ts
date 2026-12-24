import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { pagesBase } from "../vite.config";

const outputDirectory = await mkdtemp(join(tmpdir(), "musica-mathematica-worklet-"));
const configFile = resolve(dirname(fileURLToPath(import.meta.url)), "../vite.config.ts");
const productionPolicy = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self'", "font-src 'self'",
  "media-src blob:", "worker-src 'self'", "connect-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
].join("; ");

// Vitest sets NODE_ENV to "test", which Vite keeps; the bundle would then contain development React.
beforeAll(() => {
  vi.stubEnv("NODE_ENV", "production");
});

async function buildBundle(mode: "pages" | "production") {
  const outDir = join(outputDirectory, mode);
  await build({ configFile, logLevel: "silent", mode, build: { emptyOutDir: true, outDir } });

  const assetsDirectory = join(outDir, "assets");
  const assetNames = await readdir(assetsDirectory);
  const readAssets = async (pattern: RegExp) => (await Promise.all(
    assetNames.filter((name) => pattern.test(name)).map((name) => readFile(join(assetsDirectory, name), "utf8")),
  )).join("\n");

  return {
    assetsDirectory,
    assetNames,
    indexHtml: await readFile(join(outDir, "index.html"), "utf8"),
    applicationSource: await readAssets(/^index-.+\.js$/),
    stylesheet: await readAssets(/^index-.+\.css$/),
  };
}

function expectProductionBundle({ indexHtml, applicationSource, stylesheet }: Awaited<ReturnType<typeof buildBundle>>) {
  expect(indexHtml).toContain(`content="${productionPolicy}"`);
  expect(indexHtml).not.toContain("'unsafe-inline'");
  expect(indexHtml).not.toContain("ws:");
  // Development React warns about missing keys; the production build does not carry the message.
  expect(applicationSource).not.toContain("Each child in a list should have a unique");
  // The modulepreload polyfill would need `connect-src`.
  expect(applicationSource).not.toContain("relList");
  // Room for lessons, but a chart or component library would not pass unnoticed.
  expect(gzipSync(applicationSource).byteLength, "compressed application code").toBeLessThan(180_000);
  // `img-src` and `font-src` allow no inlined assets.
  expect(stylesheet).not.toContain("url(data:");
}

afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(outputDirectory, { force: true, recursive: true });
});

describe("GitHub Pages audio production bundle", () => {
  it("emits base-aware application, worker, worklet, and font assets", async () => {
    const bundle = await buildBundle("pages");
    const { assetsDirectory, assetNames, indexHtml, applicationSource, stylesheet } = bundle;
    expectProductionBundle(bundle);

    const workletAssetName = assetNames.find((name) => /^captureProcessor-.+\.js$/.test(name));

    if (!workletAssetName) throw new Error("The build emitted no captureProcessor asset.");

    const workletSource = await readFile(join(assetsDirectory, workletAssetName), "utf8");
    expect(workletSource).toContain("registerProcessor");
    expect(workletSource).toContain("musica-mathematica-capture");
    expect(workletSource).not.toContain("data:video/mp2t");
    expect(workletSource).not.toContain("captureProcessor.ts");

    const analysisWorkerAssetName = assetNames.find((name) => /^analysisWorker-.+\.js$/.test(name));
    if (!analysisWorkerAssetName) throw new Error("The build emitted no analysisWorker asset.");

    expect(applicationSource).toContain(`${pagesBase}assets/${workletAssetName}`);
    expect(applicationSource).toContain(`${pagesBase}assets/${analysisWorkerAssetName}`);
    expect(applicationSource).toContain("musicaMathematica.demo.learning.v2");

    expect(indexHtml).toContain(`${pagesBase}assets/`);
    expect(indexHtml).toContain(`href="${pagesBase}favicon.svg"`);

    expect(stylesheet).toContain(`${pagesBase}fonts/`);
  }, 120_000);
});

describe("origin-root production bundle", () => {
  it("has the production policy and the ordinary portfolio key", async () => {
    const bundle = await buildBundle("production");
    expectProductionBundle(bundle);
    expect(bundle.indexHtml).toContain(`src="/assets/`);
    expect(bundle.applicationSource).toContain("musicaMathematica.learning.v2");
  }, 120_000);
});
