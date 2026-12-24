import { memo, type ReactElement } from "react";
import { claimsByIds, evidenceLabels, sourceById, type ClaimRecord } from "../../curriculum/evidence";

export type EvidencePanelProps = Readonly<{ claimIds: readonly string[]; sourceIds: readonly string[] }>;

export const EvidencePanel = memo(function EvidencePanel({ claimIds, sourceIds }: EvidencePanelProps): ReactElement {
  const claims = claimsByIds(claimIds);
  const cited = [...new Set([...sourceIds, ...claims.flatMap((claim) => claim.sourceIds)])];
  return (
    <details className="mm-evidence">
      <summary>Claims, limits and sources</summary>
      <ol>{claims.map((claim) => <Claim claim={claim} key={claim.id} />)}</ol>
      <section className="mm-evidence__sources">
        <h3>Sources</h3>
        {cited.length === 0 ? <p>The definitions and calculations shown here need no outside source.</p> : <ul>{cited.map((id) => <Source id={id} key={id} />)}</ul>}
      </section>
    </details>
  );
});

function Claim({ claim }: Readonly<{ claim: ClaimRecord }>): ReactElement {
  return (
    <li className="mm-evidence__claim">
      <p className="mm-evidence__kind">{evidenceLabels[claim.kind]}</p>
      <div>
        <h3>{claim.statement}</h3>
        <p>Scope: {claim.scope}</p>
        <dl>
          <div><dt>You may conclude</dt><dd>{claim.allowedInference}</dd></div>
          <div><dt>Do not conclude</dt><dd>{claim.forbiddenInference}</dd></div>
          {claim.assumptions.length > 0 ? <div><dt>Assumptions</dt><dd>{claim.assumptions.join(" ")}</dd></div> : null}
        </dl>
      </div>
    </li>
  );
}

function Source({ id }: Readonly<{ id: string }>): ReactElement | null {
  const source = sourceById(id);
  if (!source) return null;
  return <li><a href={source.url} rel="noreferrer" target="_blank">{source.title}</a> ({source.authors}, {source.year}). {source.role}</li>;
}
