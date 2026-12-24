import type { ReactElement } from "react";

const onsets = [[33.5, 7.5], [51.88, 51.88], [7.5, 33.5]] as const;
const rests = [[51.88, 15.12], [59.5, 33.5], [33.5, 59.5], [15.12, 51.88], [15.12, 15.12]] as const;

/** Eight steps on a circle, three of them joined: the rhythm x . . x . . x . , and eight domains of three lessons. */
export function Mark(): ReactElement {
  return (
    <svg aria-hidden="true" className="mm-mark" focusable="false" viewBox="0 0 64 64">
      <g className="mm-mark__onsets">
        <path d="M33.5 7.5L51.88 51.88 7.5 33.5Z" />
        {onsets.map(([x, y]) => <circle cx={x} cy={y} key={`${x} ${y}`} r="6" />)}
      </g>
      <g fill="currentColor">
        {rests.map(([x, y]) => <circle cx={x} cy={y} key={`${x} ${y}`} r="3" />)}
      </g>
    </svg>
  );
}

export function Logo(): ReactElement {
  return <p className="mm-brand"><Mark /><span>Musica Mathematica</span></p>;
}
