import type { ReactElement } from "react";
import type { FactorDefinition, LessonDefinition, ObservableRecord } from "../../curriculum/contracts";
import { differenceReading, factorDifference, factorReading, formatReading, observableReading, type Reading } from "../format";
import type { RunView } from "./types";

const sourceLabels: Readonly<Record<RunView["source"], string>> = {
  model: "computed",
  synthetic: "computed",
  microphone: "from the microphone, uncalibrated",
  file: "from an audio file, uncalibrated",
};

export const runStatus = (run: RunView): string => `${run.recorded ? "Recorded" : "Preview"}, ${sourceLabels[run.source]}`;

export type RunTableProps = Readonly<{ lesson: LessonDefinition; runs: readonly RunView[]; changedFactorIds: readonly string[] }>;

/** The shown runs side by side: the changed settings first, then the readings that answer the question, then the rest. */
export function RunTable({ lesson, runs, changedFactorIds }: RunTableProps): ReactElement {
  const factors = lesson.factors.filter((factor) => changedFactorIds.includes(factor.id));
  const ids = [...new Set(runs.flatMap((run) => run.observables.map((observable) => observable.id)))];
  const isKey = (id: string): boolean => lesson.keyObservableIds.includes(id);
  const ordered = [...lesson.keyObservableIds.filter((id) => ids.includes(id)), ...ids.filter((id) => !isKey(id))];
  return (
    <div aria-label="Readings of the shown runs" className="mm-run-table" role="region" tabIndex={0}>
      <table>
        <caption className="sr-only">Settings and readings of {runs.map((run) => run.id).join(" and ")}</caption>
        <thead>
          <tr>
            <th scope="col"><span className="sr-only">Reading</span></th>
            {runs.map((run) => <th className={run.recorded ? "mm-run-table__run" : "mm-run-table__run mm-run-table__run--preview"} key={run.id} scope="col">{run.id}<span>{runStatus(run)}</span></th>)}
          </tr>
        </thead>
        <tbody>
          {factors.map((factor) => <FactorRow factor={factor} key={factor.id} runs={runs} />)}
          {ordered.map((id) => <ObservableRow id={id} isKey={isKey(id)} key={id} runs={runs} />)}
        </tbody>
      </table>
    </div>
  );
}

function FactorRow({ factor, runs }: Readonly<{ factor: FactorDefinition; runs: readonly RunView[] }>): ReactElement {
  const [from, to] = runs.map((run) => run.factors[factor.id]);
  return (
    <tr className="mm-run-table__key mm-run-table__setting">
      <th scope="row">{factor.label}</th>
      {runs.map((run, index) => <ValueCell changed={index === 1} difference={index === 1 ? factorDifference(factor, from, to) : null} key={run.id} reading={factorReading(run.factors[factor.id], factor)} />)}
    </tr>
  );
}

function ObservableRow({ id, isKey, runs }: Readonly<{ id: string; isKey: boolean; runs: readonly RunView[] }>): ReactElement {
  const records = runs.map((run) => run.observables.find((observable) => observable.id === id));
  const label = records.find((record) => record !== undefined)?.label ?? id;
  const [from, to] = records;
  const changed = from !== undefined && to !== undefined && formatted(from) !== formatted(to);
  return (
    <tr className={isKey ? "mm-run-table__key" : undefined}>
      <th scope="row">{label}</th>
      {records.map((record, index) => (
        <ValueCell
          changed={index === 1 && changed}
          difference={index === 1 && changed ? differenceReading(from.value, to.value, to.unit, to.precision) : null}
          key={runs[index].id}
          reading={record ? observableReading(record) : null}
          same={index === 1 && from !== undefined && !changed}
        />
      ))}
    </tr>
  );
}

const formatted = (record: ObservableRecord): string => formatReading(observableReading(record));

function ValueCell({ changed, difference, reading, same = false }: Readonly<{ changed: boolean; difference: Reading | null; reading: Reading | null; same?: boolean }>): ReactElement {
  if (!reading) return <td><span className="mm-value mm-value--words">–</span></td>;
  const size = reading.value.length > 8 ? " mm-value--words" : /[A-Za-z]{2}|\s/.test(reading.value) ? " mm-value--name" : "";
  return (
    <td>
      <span className={`mm-value${size}${changed ? " mm-changed" : ""}`}>
        {reading.value}{reading.unit ? <> <small>{reading.unit}</small></> : null}
      </span>
      {changed ? <span className="mm-value__change">{difference ? formatReading(difference) : "changed"}</span> : null}
      {same ? <span className="mm-value__change mm-value__change--none">same</span> : null}
    </td>
  );
}

/** Every setting of both runs, for checking what was held constant. */
export function FactorTable({ lesson, runs, changedFactorIds }: RunTableProps): ReactElement {
  return (
    <table className="mm-factor-table">
      <caption className="sr-only">All settings of {runs.map((run) => run.id).join(" and ")}</caption>
      <thead><tr><th scope="col">Setting</th>{runs.map((run) => <th key={run.id} scope="col">{run.id}</th>)}<th scope="col">Comparison</th></tr></thead>
      <tbody>
        {lesson.factors.map((factor) => {
          const changed = changedFactorIds.includes(factor.id);
          return (
            <tr key={factor.id}>
              <th scope="row">{factor.label}</th>
              {runs.map((run, index) => <td className={changed && index === 1 ? "mm-changed" : undefined} key={run.id}>{formatReading(factorReading(run.factors[factor.id], factor))}</td>)}
              <td>{changed ? "Changed" : "Held constant"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
