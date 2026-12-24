import { Profiler, StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { createDemoPortfolio } from "../src/app/demo/demoPortfolio";
import { createDrafts } from "../src/app/portfolio/drafts";
import { LessonWorkbenchController } from "../src/app/workbench/LessonWorkbenchController";
import { curriculumRegistry } from "../src/curriculum/catalog";
import { activeAttempt } from "../src/learning/portfolio/aggregate";
import type { LessonAttemptV2 } from "../src/learning/portfolio/schema";
import "../src/styles/index.css";

// `workbench.mjs` installs `window.__profile` and instruments LessonFigure to count how often the lesson is drawn.
type RenderProfile = { durations: number[]; geometry: number };
const profileWindow = window as Window & { __profile?: RenderProfile | null };

const drafts = createDrafts(undefined, "demo");

function Fixture() {
  const [attempt, setAttempt] = useState<LessonAttemptV2>(() => ({
    ...activeAttempt(curriculumRegistry, createDemoPortfolio(curriculumRegistry)),
    stage: "experiment",
  }));
  return <LessonWorkbenchController curriculum={curriculumRegistry} lesson={curriculumRegistry.defaultLesson} attempt={attempt} debriefActions={null} drafts={drafts} onAttemptChange={setAttempt} onPersistenceMessage={() => {}} onRestart={() => {}} />;
}

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Missing #root element for the workbench profile.");
createRoot(rootElement).render(
  <StrictMode>
    <Profiler id="workbench" onRender={(_id, phase, actualDuration) => {
      if (profileWindow.__profile && phase !== "mount") profileWindow.__profile.durations.push(actualDuration);
    }}>
      <Fixture />
    </Profiler>
  </StrictMode>,
);
