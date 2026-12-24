import type { ReactElement } from "react";
import type { CurriculumDomainId } from "../curriculum/contracts";

type Glyph = Readonly<{ stroke?: string; width?: number; fill?: string; dots?: readonly (readonly [number, number, number])[] }>;

/** One small drawing per domain, taken from its mathematics. */
const glyphs: Readonly<Record<CurriculumDomainId, Glyph>> = {
  "phase-proportion": { stroke: "M32 7a25 25 0 1 1 0 50a25 25 0 1 1 0-50", width: 5, fill: "M32 32V7A25 25 0 0 1 49.68 49.68Z" },
  "ensemble-dynamics": { stroke: "M32 8a24 24 0 1 1 0 48a24 24 0 1 1 0-48M32 32L40.66 21.68", width: 3.5, dots: [[32, 32, 4.5], [20, 11.22, 7], [47.43, 13.61, 7], [54.55, 40.21, 7]] },
  "rhythm-meter": { stroke: "M4 56v-48M12 56v-12M20 56v-24M28 56v-12M36 56v-36M44 56v-12M52 56v-24M60 56v-12", width: 4.5 },
  "pitch-tuning": { stroke: "M35 18A20 20 0 0 1 35 58A26 26 0 0 1 35 6", width: 5, dots: [[35, 18, 4], [35, 6, 4]] },
  "harmony-geometry": { stroke: "M44.5 10.35L57 32L44.5 53.65L19.5 53.65L7 32L19.5 10.35ZM44.5 10.35L19.5 53.65M57 32L7 32M44.5 53.65L19.5 10.35", width: 3, dots: [[44.5, 10.35, 5], [57, 32, 5], [44.5, 53.65, 5], [19.5, 53.65, 5], [7, 32, 5], [19.5, 10.35, 5], [32, 32, 5]] },
  "timbre-acoustics": { stroke: "M6 32C12.31 12 17.02 12 23.33 32C29.64 52 34.36 52 40.67 32C46.98 12 51.69 12 58 32M6 32C12.31 52 17.02 52 23.33 32C29.64 12 34.36 12 40.67 32C46.98 52 51.69 52 58 32", width: 4, dots: [[6, 32, 5], [58, 32, 5]] },
  "probability-form": { stroke: "M32 10L17 32M32 10L46 32L36 54M46 32L56 54", width: 4, dots: [[32, 10, 4], [46, 32, 4], [17, 34, 10], [36, 54, 7.1], [56, 54, 7.1]] },
  "measurement-inference": { stroke: "M4 12H60M4 5v14M60 5v14M12.2 32H51.8M12.2 25v14M51.8 25v14M18 52H46M18 45v14M46 45v14", width: 4, dots: [[32, 12, 5.5], [32, 32, 5.5], [32, 52, 5.5]] },
};

export function DomainGlyph({ domainId }: Readonly<{ domainId: CurriculumDomainId }>): ReactElement {
  const { stroke, width, fill, dots = [] } = glyphs[domainId];
  return (
    <svg aria-hidden="true" className="mm-glyph" focusable="false" viewBox="0 0 64 64">
      {stroke ? <path d={stroke} fill="none" stroke="currentColor" strokeWidth={width} /> : null}
      {fill ? <path d={fill} fill="currentColor" /> : null}
      {dots.map(([x, y, r]) => <circle cx={x} cy={y} fill="currentColor" key={`${x} ${y}`} r={r} />)}
    </svg>
  );
}
