import type { ReactElement } from "react";

const paths = {
  check: "m5 12.5 4.2 4.2L19 7",
  lock: "M6 11h12v9H6Zm2 0V8a4 4 0 0 1 8 0v3",
  pause: "M9 6v12m6-12v12",
  play: "m8 5 10 7-10 7Z",
  reset: "M5.1 9A7.5 7.5 0 1 1 5 15m.1-6V4m0 5h5",
  step: "M6 5v14l9-7Zm12 0v14",
  warning: "M12 4 3.5 20h17ZM12 9v5m0 3v.2",
} as const;

export function InterfaceIcon({ name }: Readonly<{ name: keyof typeof paths }>): ReactElement {
  return <svg aria-hidden="true" className="mm-icon" fill="none" focusable="false" viewBox="0 0 24 24"><path d={paths[name]} /></svg>;
}
