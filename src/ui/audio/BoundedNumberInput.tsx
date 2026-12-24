import { useId, useState, type ReactElement } from "react";

/** The number a draft stands for, or null when it is not a number inside the limits. */
export function parseBoundedNumber(draft: string, minimum: number, maximum: number): number | null {
  if (draft.trim() === "") return null;
  const value = Number(draft);
  return Number.isFinite(value) && value >= minimum && value <= maximum ? value : null;
}

/** Keeps what is being typed to itself and passes the number on when the field is left or Enter is pressed. */
export function BoundedNumberInput({
  disabled,
  label,
  maximum,
  minimum,
  onChange,
  step,
  value,
}: Readonly<{
  disabled: boolean;
  label: string;
  maximum: number;
  minimum: number;
  onChange: (value: number) => void;
  step: number;
  value: number;
}>): ReactElement {
  const hintId = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [rejected, setRejected] = useState(false);

  function commit(): void {
    if (draft === null) return;
    const next = parseBoundedNumber(draft, minimum, maximum);
    setDraft(null);
    setRejected(next === null);
    if (next !== null && next !== value) onChange(next);
  }

  return (
    <div className="mm-audio-input__field">
      <label>
        <span>{label}</span>
        <input
          aria-describedby={hintId}
          disabled={disabled}
          max={maximum}
          min={minimum}
          step={step}
          type="number"
          value={draft ?? String(value)}
          onBlur={commit}
          onChange={(event) => {
            setRejected(false);
            setDraft(event.currentTarget.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
          }}
        />
      </label>
      <small className="mm-audio-input__hint" id={hintId} role={rejected ? "alert" : undefined}>
        {rejected ? `Enter a number from ${minimum} to ${maximum}. The last value is back.` : `${minimum} to ${maximum} s`}
      </small>
    </div>
  );
}
