import { useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import type { LessonDefinition } from "../../curriculum/contracts";
import type { LessonAttemptV2 } from "../../learning/portfolio/schema";
import type { LessonResponseField } from "../../learning/stages";
import { formatFactorValue } from "../format";
import { InterfaceIcon } from "../Icon";
import { ChangeHeadline } from "./ChangeHeadline";
import { FactorInspector } from "./FactorInspector";
import { FactorTable, RunTable } from "./RunTable";
import type { DraftField, InquiryMessage, LessonWorkbenchRuntimeView, ResponseStage } from "./types";

export type StageProps = Readonly<{
  attempt: LessonAttemptV2;
  lesson: LessonDefinition;
  runtime: LessonWorkbenchRuntimeView;
  /** The lesson's drawing of the shown runs; empty axes before the prediction is committed. */
  figure: ReactElement | null;
  transport: ReactElement | null;
  audioInput: ReactElement | null;
  debriefActions: ReactElement | null;
}>;

export function InquiryStage(props: StageProps): ReactElement {
  const { attempt: { stage }, lesson } = props;
  switch (stage) {
    case "orient": return <Orient {...props} />;
    case "predict": return <Predict {...props} />;
    case "experiment": return <Experiment {...props} />;
    case "compare": return <Compare {...props} />;
    case "explain": return <Explain {...props} />;
    case "perform": return (
      <Answer {...props} button="Save reflection & continue" field="performanceReflection" heading="Take the question to your instrument" label="What did hearing or performing add that the model did not?" nextStage="transfer" prompt={`${lesson.performPrompt} No recording is required.`} />
    );
    case "transfer": return (
      <Answer {...props} button="Save response & finish" field="transferResponse" heading="Where would you use this reasoning?" label="My answer" nextStage="debrief" prompt={lesson.transferPrompt} />
    );
    case "debrief": return <Debrief {...props} />;
  }
}

function StageHead({ heading, children }: Readonly<{ heading: string; children: ReactNode }>): ReactElement {
  return <div className="mm-stage-head"><h2 id="mm-stage-heading" tabIndex={-1}>{heading}</h2><p>{children}</p></div>;
}

/** Always present, so that assistive technology announces what is put into it. */
function StageMessage({ message }: Readonly<{ message: InquiryMessage | null }>): ReactElement {
  return <div className="mm-stage-message" role="status">{message ? <p key={message.count}>{message.text}</p> : null}</div>;
}

function LockedPrediction({ prediction }: Readonly<{ prediction: string | undefined }>): ReactElement | null {
  return prediction ? <div className="mm-prediction"><h3><InterfaceIcon name="lock" />My prediction, locked</h3><p className="mm-written">{prediction}</p></div> : null;
}

function DraftArea({ field, label, rows, runtime }: Readonly<{ field: DraftField; label: string; rows: number; runtime: LessonWorkbenchRuntimeView }>): ReactElement {
  return <label className="mm-answer"><span>{label}</span><textarea defaultValue={runtime.draft(field)} minLength={8} name={field} onChange={(event) => { runtime.keepDraft(field, event.currentTarget.value); }} required rows={rows} /></label>;
}

function Orient({ figure, lesson, runtime }: StageProps): ReactElement {
  return (
    <div className="mm-split">
      <div className="mm-split__text">
        <h2 id="mm-stage-heading" tabIndex={-1}>What you will find out</h2>
        <p className="mm-lead">{lesson.objective}</p>
        <p>First you write down what you expect. Then you record two runs that differ in one setting, compare them and explain the difference.</p>
        <button className="mm-primary-action" onClick={runtime.beginPrediction} type="button">Start with a prediction</button>
      </div>
      <div className="mm-split__figure">{figure}</div>
    </div>
  );
}

function Predict({ figure, lesson, runtime }: StageProps): ReactElement {
  return (
    <>
      <StageHead heading="Predict">{lesson.predictionPrompt}</StageHead>
      <div className="mm-split">
        <form className="mm-split__text" onSubmit={runtime.savePrediction}>
          <DraftArea field="prediction" label="My prediction" rows={5} runtime={runtime} />
          <p className="mm-small">It is locked when the experiment begins, so that the comparison can test it.</p>
          <button className="mm-primary-action" type="submit">Commit prediction & begin</button>
          <StageMessage message={runtime.message} />
        </form>
        <div className="mm-split__figure">
          {figure}
          <dl aria-label="Starting settings" className="mm-givens">
            {lesson.factors.map((factor) => <div key={factor.id}><dt>{factor.label}</dt><dd>{formatFactorValue(runtime.factors[factor.id], factor)}</dd></div>)}
          </dl>
        </div>
      </div>
    </>
  );
}

function Experiment({ attempt, audioInput, figure, lesson, runtime, transport }: StageProps): ReactElement {
  const { comparison, recordLabel, removableRun, runs } = runtime;
  const baseline = attempt.trials.at(-1);
  return (
    <>
      <StageHead heading="Experiment">{lesson.experimentPrompt}</StageHead>
      <LockedPrediction prediction={attempt.prediction} />
      <form className="mm-work" onSubmit={(event) => { event.preventDefault(); runtime.recordCurrentRun(); }}>
        {/* The first submit button answers the Enter key. A disabled one keeps Enter in a field from recording a run. */}
        <button disabled hidden type="submit" />
        <div className="mm-work__figure">{figure}{transport}</div>
        <section aria-label={`Settings of ${recordLabel}`} className="mm-work__control">
          <div className="mm-work__run"><h3>{recordLabel}</h3><p>Preview, not recorded</p></div>
          <FactorInspector audioInput={audioInput} baseline={baseline} inputMode={runtime.inputMode} lesson={lesson} onFactorChange={runtime.updateFactor} onInputModeChange={runtime.changeInputMode} values={runtime.factors} />
          <NoteField label={`Note for ${recordLabel}`} note={runtime.note} onChange={runtime.setNote} />
          <div className="mm-actions">
            <button className="mm-primary-action" disabled={!runtime.readyToRecord} type="submit">Record {recordLabel}</button>
            <StageMessage message={runtime.message} />
            <button aria-describedby="mm-comparison-reason" className="mm-secondary-action" disabled={!comparison.valid} onClick={runtime.openComparison} type="button">Compare the last two runs</button>
            <p className={!comparison.valid && attempt.trials.length > 1 ? "mm-small mm-small--blocks" : "mm-small"} id="mm-comparison-reason">{comparison.reason}</p>
            {removableRun ? <button className="mm-text-action" onClick={runtime.removeLatestRun} type="button">Remove {removableRun}</button> : null}
          </div>
        </section>
        <div className="mm-work__readings">
          <RunTable changedFactorIds={runtime.changedFactorIds} lesson={lesson} runs={runs} />
          <Notes runs={runs} />
        </div>
      </form>
    </>
  );
}

/** Opens by itself for a note that is there, and stays open while the learner empties it. */
function NoteField({ label, note, onChange }: Readonly<{ label: string; note: string; onChange: (text: string) => void }>): ReactElement {
  const [opened, setOpened] = useState(false);
  return (
    <details className="mm-note" onToggle={(event) => { setOpened(event.currentTarget.open); }} open={opened || note !== ""}>
      <summary>Add a note</summary>
      <label><span className="sr-only">{label}</span><textarea onChange={(event) => { setOpened(true); onChange(event.currentTarget.value); }} rows={3} value={note} /></label>
    </details>
  );
}

function Notes({ runs }: Pick<LessonWorkbenchRuntimeView, "runs">): ReactElement | null {
  const noted = runs.filter((run) => run.note);
  if (noted.length === 0) return null;
  return <dl className="mm-notes">{noted.map((run) => <div key={run.id}><dt>Note on {run.id}</dt><dd className="mm-written">{run.note}</dd></div>)}</dl>;
}

function Evidence({ figure, lesson, runtime, transport }: Pick<StageProps, "figure" | "lesson" | "runtime" | "transport">): ReactElement {
  const { changedFactorIds, runs } = runtime;
  return (
    <>
      <ChangeHeadline changedFactorIds={changedFactorIds} lesson={lesson} runs={runs} />
      <div className="mm-work__figure">{figure}{transport}</div>
    </>
  );
}

function Compare(props: StageProps): ReactElement {
  const { attempt, lesson, runtime } = props;
  return (
    <>
      <StageHead heading="Compare your recorded runs">{runtime.comparison.reason}</StageHead>
      <LockedPrediction prediction={attempt.prediction} />
      <div className="mm-work mm-work--wide">
        <Evidence {...props} />
        <div className="mm-work__readings">
          <RunTable changedFactorIds={runtime.changedFactorIds} lesson={lesson} runs={runtime.runs} />
          <details><summary>All settings of both runs</summary><FactorTable changedFactorIds={runtime.changedFactorIds} lesson={lesson} runs={runtime.runs} /></details>
          <p className="mm-small">This describes a difference. It is not a score or a grade.</p>
        </div>
        <div className="mm-work__control mm-actions">
          <Notes runs={runtime.runs} />
          <button className="mm-primary-action" onClick={runtime.openInterpretation} type="button">Explain the difference</button>
          <button className="mm-secondary-action" onClick={runtime.recordAnotherRun} type="button">Record another run</button>
          <StageMessage message={runtime.message} />
        </div>
      </div>
    </>
  );
}

function Explain(props: StageProps): ReactElement {
  const { attempt, lesson, runtime } = props;
  return (
    <>
      <StageHead heading="What changed, and why?">{lesson.interpretationPrompt}</StageHead>
      <LockedPrediction prediction={attempt.prediction} />
      <div className="mm-work">
        <Evidence {...props} />
        <form className="mm-work__control mm-actions" onSubmit={(event) => { runtime.saveResponse(event, "explanation", "perform"); }}>
          <DraftArea field="explanation" label="My explanation" rows={9} runtime={runtime} />
          <button className="mm-primary-action" type="submit">Save explanation & continue</button>
          <StageMessage message={runtime.message} />
          <button className="mm-text-action" onClick={runtime.recordAnotherRun} type="button">Record another run</button>
        </form>
        <div className="mm-work__readings"><RunTable changedFactorIds={runtime.changedFactorIds} lesson={lesson} runs={runtime.runs} /></div>
      </div>
    </>
  );
}

type AnswerProps = StageProps & Readonly<{
  button: string;
  field: LessonResponseField;
  heading: string;
  label: string;
  nextStage: ResponseStage;
  prompt: string;
}>;

function Answer({ button, field, figure, heading, label, nextStage, prompt, runtime, transport }: AnswerProps): ReactElement {
  return (
    <>
      <StageHead heading={heading}>{prompt}</StageHead>
      <div className="mm-split">
        <form className="mm-split__text" key={field} onSubmit={(event: FormEvent<HTMLFormElement>) => { runtime.saveResponse(event, field, nextStage); }}>
          <DraftArea field={field} label={label} rows={8} runtime={runtime} />
          <button className="mm-primary-action" type="submit">{button}</button>
          <StageMessage message={runtime.message} />
        </form>
        <div className="mm-split__figure">{figure}{transport}</div>
      </div>
    </>
  );
}

function Debrief(props: StageProps): ReactElement {
  const { attempt, debriefActions, lesson, runtime } = props;
  const answers = [
    ["My prediction", attempt.prediction],
    ["My explanation", attempt.explanation],
    ["At the instrument", attempt.performanceReflection],
    ["In another context", attempt.transferResponse],
  ] as const;
  return (
    <>
      <StageHead heading="Your inquiry is recorded">Read your prediction again next to the result. Finishing is not a grade.</StageHead>
      <div className="mm-work mm-work--debrief">
        <Evidence {...props} />
        <div className="mm-work__control">
          <dl className="mm-record">{answers.map(([name, text]) => <div key={name}><dt>{name}</dt><dd className="mm-written">{text}</dd></div>)}</dl>
          {debriefActions}
        </div>
        <div className="mm-work__readings">
          <RunTable changedFactorIds={runtime.changedFactorIds} lesson={lesson} runs={runtime.runs} />
          <Notes runs={runtime.runs} />
        </div>
      </div>
    </>
  );
}
