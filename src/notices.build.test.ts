import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string): string => readFileSync(resolve(root, path), "utf8");
const table = read("THIRD_PARTY_NOTICES.md");
const licences = read("public/third-party-licenses.txt");

const versionOf = (name: string, from: string): string => {
  const path = createRequire(from).resolve(`${name}/package.json`);
  return (JSON.parse(readFileSync(path, "utf8")) as { version: string }).version;
};
const here = import.meta.url;
const reactDom = createRequire(here).resolve("react-dom/package.json");

describe("third-party notices", () => {
  it.each([
    ["`fft.js`", "fft.js", versionOf("fft.js", here)],
    ["React", "React", versionOf("react", here)],
    ["React DOM", "React DOM", versionOf("react-dom", here)],
    // Not a direct dependency, but part of the bundle through React DOM.
    ["Scheduler", "Scheduler", versionOf("scheduler", reactDom)],
  ])("name the installed version of %s", (row, heading, version) => {
    expect(table).toContain(`| ${row} | ${version} |`);
    expect(licences).toContain(`${heading} ${version}`);
  });

  it("name every font family that is shipped", () => {
    const families = new Set(readdirSync(resolve(root, "public/fonts")).filter((name) => name.endsWith(".woff2")).map((name) => name.split(/-(?:latin|greek)/)[0]));
    expect([...families].sort()).toEqual(["archivo", "source-serif-4"]);
    for (const name of ["Archivo", "Source Serif 4"]) {
      expect(table).toContain(`| ${name} |`);
      expect(licences).toContain(name);
    }
  });
});
