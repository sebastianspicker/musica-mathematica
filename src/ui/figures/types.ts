import type { ReactElement } from "react";

/** Where the playhead of one run may stand, in the drawing's own axis units. */
export type PanelArea =
  | Readonly<{ top: number; bottom: number; x: (value: number) => number }>
  | Readonly<{ cx: number; cy: number; radius: number }>;

export type Drawing = Readonly<{ height: number; content: ReactElement; areas: readonly PanelArea[] }>;
