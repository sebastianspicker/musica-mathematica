import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";

// Use the real Pages build in a fresh context, with synthetic lesson data only.
const url = process.argv[2] ?? "http://127.0.0.1:4175/musica-mathematica/";
const output = fileURLToPath(new URL("../docs/assets/screenshots/", import.meta.url));

const images = new Map();

async function capture(page, name) {
  await page.evaluate(() => scrollTo(0, 0));
  await expect(page.locator("vite-error-overlay")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  images.set(name, await page.screenshot({ animations: "disabled", fullPage: name !== "curriculum" }));
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
    locale: "en-GB",
    timezoneId: "UTC",
    colorScheme: "light",
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type())) errors.push(message.text());
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto(url);
  await expect(page).toHaveTitle("From BPM to Period · Musica Mathematica");
  await expect(page.locator(".mm-foot").getByText("demo data only")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Compare your recorded runs", exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await capture(page, "controlled-comparison");

  await button("Lessons").click();
  await expect(page.getByRole("dialog", { name: "Lessons" })).toBeVisible();
  await expect(page.locator(".mm-index__lesson")).toHaveCount(24);
  await capture(page, "curriculum");
  await page.keyboard.press("Escape");
  await expect(button("Lessons")).toBeFocused();

  await button("Restart lesson").click();
  await page.getByRole("dialog", { name: "Restart this lesson?" }).getByRole("button", { name: "Restart lesson", exact: true }).click();
  await expect(button("Start with a prediction")).toBeVisible();
  await capture(page, "workbench-overview");
  await button("Start with a prediction").click();
  await page.locator('[name="prediction"]').fill("At 120 BPM, each beat will last 0.500 seconds instead of 0.667 seconds. Beats per bar will stay at four.");
  await button("Commit prediction & begin").click();
  await button("Record Run A").click();
  await page.getByLabel("Tempo", { exact: true }).fill("120");
  await expect(page.locator(".mm-figure")).toContainText("beat 0.500 s");
  await page.getByLabel("Tempo", { exact: true }).blur();
  await capture(page, "experiment");
  expect(errors).toEqual([]);
  // Written together at the end, so that a failed run leaves the old set complete.
  await mkdir(output, { recursive: true });
  for (const [name, image] of images) await writeFile(`${output}${name}.png`, image);
  console.log(`Captured ${images.size} screenshots from ${page.url()} in ${output}`);
} finally {
  await browser.close();
}
