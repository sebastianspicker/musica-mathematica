import type { ReactElement, ReactNode } from "react";
import { typesetEquation, type EquationPart } from "./typesetEquation";

/** A typeset equation. Assistive technology receives the curriculum's source text. */
export function Equation({ source }: Readonly<{ source: string }>): ReactElement {
  return <span className="mm-equation" role="math" aria-label={source}>
    <span aria-hidden="true">{chunksOf(typesetEquation(source)).map((chunk, index) => <span className="mm-equation__chunk" key={index}>{renderParts(chunk)}</span>)}</span>
  </span>;
}

/** Anything with a sub- or superscript, and Greek letters written out. */
const symbols = /([A-Za-z0-9]+(?:[_^](?:\([^)]*\)|[A-Za-z0-9]+))+|\b(?:tau|Omega|Delta [a-z])\b)/;

/** Sets the symbols inside a sentence, such as "d_VL", like those of the equation it explains. */
export function TextWithSymbols({ text }: Readonly<{ text: string }>): ReactElement {
  return <>{text.split(symbols).map((part, index) => (index % 2 === 1 ? <span className="mm-symbol" key={index}><Equation source={part} /></span> : part))}</>;
}

/** Splits an equation where a line may break: before a second equals sign, after a semicolon, before a further term or a further factor in brackets. */
function chunksOf(parts: readonly EquationPart[]): readonly (readonly EquationPart[])[] {
  const chunks: EquationPart[][] = [[]];
  let depth = 0;
  for (const part of parts) {
    if (part.kind === "op" && "text" in part && "([".includes(part.text)) depth += 1;
    if (part.kind === "op" && "text" in part && ")]".includes(part.text)) depth -= 1;
    const previous = chunks[chunks.length - 1].at(-1);
    const opensFactor = depth === 1 && part.kind === "op" && "text" in part && part.text === "(" && previous?.kind === "sep";
    const startsLine = opensFactor || (depth === 0 && (part.kind === "bin" || (isEquals(part) && chunks[chunks.length - 1].some(isEquals))));
    if (startsLine && chunks[chunks.length - 1].length > 0) chunks.push([]);
    chunks[chunks.length - 1].push(part);
    if (part.kind === "sep" && part.text === ";") chunks.push([]);
  }
  return chunks.filter((chunk) => chunk.length > 0);
}

const isEquals = (part: EquationPart): boolean => part.kind === "rel" && "text" in part && part.text === "=";

function renderParts(parts: readonly EquationPart[]): ReactNode[] {
  return parts.map((part, index) => {
    if ("parts" in part) {
      if (part.kind === "sqrt") return <span className="mm-equation__sqrt" key={index}>√<span>{renderParts(part.parts)}</span></span>;
      const Tag = part.kind;
      return <Tag key={index}>{renderParts(part.parts)}</Tag>;
    }
    if (part.kind === "sep") return part.text === ";" ? <span className="mm-equation__sep" key={index}>;</span> : " ";
    return <span className={`mm-equation__${part.kind}`} key={index}>{part.text}</span>;
  });
}
