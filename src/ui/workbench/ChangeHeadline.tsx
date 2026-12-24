import type { ReactElement } from "react";
import type { LessonDefinition } from "../../curriculum/contracts";
import { factorDifference, factorReading, formatReading } from "../format";
import type { RunView } from "./types";

/** States the one setting that tells the two runs apart, as large as the page allows. */
export function ChangeHeadline({ lesson, runs, changedFactorIds }: Readonly<{ lesson: LessonDefinition; runs: readonly RunView[]; changedFactorIds: readonly string[] }>): ReactElement | null {
  const factor = lesson.factors.find(({ id }) => id === changedFactorIds[0]);
  if (!factor || changedFactorIds.length !== 1 || runs.length !== 2) return null;
  const [from, to] = runs.map((run) => factorReading(run.factors[factor.id], factor));
  const difference = factorDifference(factor, runs[0].factors[factor.id], runs[1].factors[factor.id]);
  const held = lesson.factors.filter(({ id }) => id !== factor.id).map(({ label }) => label);
  const words = from.value.length + to.value.length > 10;
  return (
    <div className="mm-change">
      <p className="mm-change__label">{factor.label}</p>
      <p className={`mm-change__values${words ? " mm-change__values--words" : ""}`}>
        {from.value}<span aria-hidden="true"> → </span><span className="sr-only"> to </span><span className="mm-changed">{to.value}</span>
      </p>
      {to.unit ? <p className="mm-change__unit">{to.unit}</p> : null}
      {difference ? <p className="mm-change__difference mm-changed">{formatReading(difference)}</p> : null}
      {held.length > 0 ? <p className="mm-change__held">Held constant: {held.join(", ")}.</p> : null}
    </div>
  );
}
