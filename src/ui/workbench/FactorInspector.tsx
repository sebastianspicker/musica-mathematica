import { useId, useState, type KeyboardEvent, type ReactElement } from "react";
import type { FactorDefinition, FactorValue, InputMode, LessonDefinition, NumberFactor, SelectFactor, ToggleFactor } from "../../curriculum/contracts";
import { factorDecimals, formatNumber } from "../format";

export type FactorInspectorProps = Readonly<{
  lesson: LessonDefinition;
  values: Readonly<Record<string, FactorValue>>;
  /** The recorded run these settings are compared with, if there is one. */
  baseline?: Readonly<{ id: string; factors: Readonly<Record<string, FactorValue>> }>;
  inputMode: InputMode;
  /** Shown under the source, where a microphone or a file is chosen. */
  audioInput: ReactElement | null;
  onFactorChange: (factorId: string, value: FactorValue) => void;
  onInputModeChange: (mode: InputMode) => void;
}>;

const inputModeLabels: Readonly<Record<InputMode, string>> = { synthetic: "Model", microphone: "Microphone", file: "Audio file" };
/** With more settings than this, the ones the task does not name move into a disclosure. */
const visibleFactors = 3;

export function FactorInspector({ lesson, values, baseline, inputMode, audioInput, onFactorChange, onInputModeChange }: FactorInspectorProps): ReactElement {
  const instanceId = useId();
  const [othersOpen, setOthersOpen] = useState(false);
  const suggested = lesson.factors.filter((factor) => factor.id === lesson.suggestedChange.factorId);
  const others = lesson.factors.filter((factor) => factor.id !== lesson.suggestedChange.factorId);
  const control = (factor: FactorDefinition, main: boolean): ReactElement => {
    const value = values[factor.id] ?? factor.defaultValue;
    const before = baseline?.factors[factor.id];
    const note = before === undefined ? null : before === value ? "same" : "changed";
    return <FactorControl baselineId={baseline?.id} factor={factor} id={`${instanceId}-${factor.id}`} key={factor.id} main={main} note={note} onChange={(next) => { onFactorChange(factor.id, next); }} value={value} />;
  };

  return (
    <div className="mm-factor-inspector">
      {lesson.inputModes.length > 1 ? (
        <div className="mm-factor">
          <label htmlFor={`${instanceId}-source`}>Source</label>
          <select id={`${instanceId}-source`} value={inputMode} onChange={(event) => { onInputModeChange(event.currentTarget.value as InputMode); }}>
            {lesson.inputModes.map((mode) => <option key={mode} value={mode}>{inputModeLabels[mode]}</option>)}
          </select>
        </div>
      ) : null}
      {audioInput}
      <fieldset>
        <legend className="sr-only">Settings</legend>
        {suggested.map((factor) => control(factor, true))}
        {lesson.factors.length <= visibleFactors ? others.map((factor) => control(factor, false)) : (
          <details onInvalidCapture={() => { setOthersOpen(true); }} onToggle={(event) => { setOthersOpen(event.currentTarget.open); }} open={othersOpen}>
            <summary>Other settings ({others.length})</summary>
            {others.map((factor) => control(factor, false))}
          </details>
        )}
      </fieldset>
    </div>
  );
}

type ControlProps<Factor extends FactorDefinition, Value extends FactorValue> = Readonly<{
  factor: Factor;
  id: string;
  value: Value;
  onChange: (value: FactorValue) => void;
}>;

function FactorControl({ factor, id, main, note, baselineId, value, onChange }: ControlProps<FactorDefinition, FactorValue> & Readonly<{ main: boolean; note: "changed" | "same" | null; baselineId: string | undefined }>): ReactElement {
  const className = `mm-factor${main ? " mm-factor--main" : ""}${note === "changed" ? " mm-factor--changed" : ""}`;
  const state = note === "changed" ? <span className="mm-factor__state mm-changed">changed from {baselineId}</span> : null;
  if (factor.kind === "toggle") {
    return (
      <div className={className}>
        <ToggleControl factor={factor} id={id} onChange={onChange} value={value === true} />
        {state}
        <p id={`${id}-help`}>{factor.help}</p>
      </div>
    );
  }
  return (
    <div className={className}>
      <label htmlFor={id}>{factor.label}</label>
      {state}
      {factor.kind === "select"
        ? <SelectControl factor={factor} id={id} onChange={onChange} value={typeof value === "string" ? value : factor.defaultValue} />
        : <NumberControl factor={factor} id={id} onChange={onChange} value={typeof value === "number" ? value : factor.defaultValue} />}
    </div>
  );
}

function ToggleControl({ factor, id, value, onChange }: ControlProps<ToggleFactor, boolean>): ReactElement {
  return <label className="mm-check" htmlFor={id}><input aria-describedby={`${id}-help`} checked={value} id={id} onChange={(event) => { onChange(event.currentTarget.checked); }} type="checkbox" />{factor.label}</label>;
}

function SelectControl({ factor, id, value, onChange }: ControlProps<SelectFactor, string>): ReactElement {
  return (
    <>
      <select aria-describedby={`${id}-help`} id={id} onChange={(event) => { onChange(event.currentTarget.value); }} value={value}>
        {factor.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <p id={`${id}-help`}>{factor.help}</p>
    </>
  );
}

/** A text field, because browsers write number fields in their own language and some refuse a decimal comma. */
function NumberControl({ factor, id, value, onChange }: ControlProps<NumberFactor, number>): ReactElement {
  const [draft, setDraft] = useState<Readonly<{ text: string; from: number }> | null>(null);
  // Typing is not interrupted; the problem shows once the field was left, and stays until the number is right.
  const [left, setLeft] = useState(false);
  // A draft stands for the value it was typed over; when that value changes elsewhere, the draft is out of date.
  const typed = draft?.from === value ? draft.text : null;
  const text = typed ?? value.toFixed(factorDecimals(value, factor.step));
  const invalid = typed !== null && parseFactorNumber(typed, factor) === null;
  const refused = invalid && left;
  const unit = factor.unit ?? "";
  const range = `${formatNumber(factor.min)} to ${formatNumber(factor.max)}${unit ? ` ${unit}` : ""}`;
  const problem = `Enter a number from ${range} in steps of ${factor.step}.`;

  function type(next: string): void {
    const parsed = parseFactorNumber(next, factor);
    setDraft({ text: next, from: parsed ?? value });
    if (parsed !== null) setLeft(false);
    if (parsed !== null && parsed !== value) onChange(parsed);
  }

  function step(direction: -1 | 1): void {
    const next = stepNumberFactorValue(value, factor, direction);
    setDraft(null);
    setLeft(false);
    if (next !== value) onChange(next);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    step(event.key === "ArrowUp" ? 1 : -1);
  }

  return (
    <>
      <div className="mm-stepper">
        <button aria-disabled={value <= factor.min} aria-label={`Decrease ${factor.label}`} onClick={() => { step(-1); }} type="button">−</button>
        <input
          aria-describedby={`${id}-help`}
          aria-invalid={invalid || undefined}
          aria-valuemax={factor.max}
          aria-valuemin={factor.min}
          aria-valuenow={value}
          aria-valuetext={invalid ? text : `${text} ${unit}`.trim()}
          autoComplete="off"
          id={id}
          inputMode={factor.min < 0 ? "text" : "decimal"}
          onBlur={() => { setLeft(true); }}
          onChange={(event) => { type(event.currentTarget.value); }}
          onInvalid={() => { setLeft(true); }}
          onKeyDown={onKeyDown}
          // Keeps the browser from submitting a run while the text is not a number in the range.
          ref={(element) => { element?.setCustomValidity(invalid ? problem : ""); }}
          role="spinbutton"
          size={5}
          type="text"
          value={text}
        />
        <button aria-disabled={value >= factor.max} aria-label={`Increase ${factor.label}`} onClick={() => { step(1); }} type="button">+</button>
        {unit ? <span aria-hidden="true" className="mm-stepper__unit">{unit}</span> : null}
      </div>
      {/* The problem takes the place of the help, so that the button being pressed does not move away. */}
      {refused ? null : <p id={`${id}-help`}>{factor.help} {range}, in steps of {factor.step}.</p>}
      <div role="alert">{refused ? <p className="mm-factor__error" id={`${id}-help`}>{problem}</p> : null}</div>
    </>
  );
}

/** Reads what was typed; a comma counts as a decimal point. Null when it is not one of the values the setting can take. */
export function parseFactorNumber(text: string, factor: NumberFactor): number | null {
  const typed = text.trim().replace("−", "-");
  // The page itself writes 30,000 where values are that large; there a comma before three digits groups them.
  const grouped = factor.max >= 10_000 && /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(typed);
  const plain = grouped ? typed.replaceAll(",", "") : typed.replace(",", ".");
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(plain)) return null;
  const value = Number(plain);
  if (value < factor.min || value > factor.max) return null;
  const steps = (value - factor.min) / factor.step;
  return Math.abs(steps - Math.round(steps)) < 1e-6 ? value : null;
}

export function stepNumberFactorValue(value: number, factor: NumberFactor, direction: -1 | 1): number {
  return Math.min(factor.max, Math.max(factor.min, Number((value + direction * factor.step).toPrecision(12))));
}
