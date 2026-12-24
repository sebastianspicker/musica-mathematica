import { Component, type ReactElement, type ReactNode } from "react";
import { clearPortfolio, readStoredOriginals } from "../learning/portfolio/repository";
import type { StoragePort } from "../learning/portfolio/schema";
import { downloadPortfolioJson, portfolioFilename } from "./portfolio/download";
import { tabStorage } from "./portfolio/browserStorage";
import { createDrafts } from "./portfolio/drafts";

type RootErrorBoundaryProps = Readonly<{
  children: ReactNode;
  /** The storage the app itself uses; in the demo that is the demo's own record. */
  storage: StoragePort | undefined;
  demoMode?: boolean;
  /** Where unfinished answers of this tab are kept. */
  draftStorage?: StoragePort | undefined;
  confirmClear?: () => boolean;
  download?: (json: string, filename: string) => void;
  reload?: () => void;
}>;

type RootErrorState = Readonly<{ failed: boolean; clearFailed: boolean }>;

/** Last resort when the app cannot render at all: saved data stays as it is unless the learner clears it. */
export class RootErrorBoundary extends Component<RootErrorBoundaryProps, RootErrorState> {
  override state: RootErrorState = { failed: false, clearFailed: false };

  static getDerivedStateFromError(): Partial<RootErrorState> {
    return { failed: true };
  }

  readonly downloadStored = (which: "current" | "backup"): void => {
    const raw = readStoredOriginals(this.props.storage)[which];
    if (raw === null) return;
    (this.props.download ?? downloadPortfolioJson)(raw, portfolioFilename(new Date(), this.props.demoMode === true, which === "current" ? "original" : "copy"));
  };

  readonly clearAndReload = (): void => {
    const confirmClear = this.props.confirmClear
      ?? (() => window.confirm(this.props.demoMode ? "Reset the demo data?" : "Remove all saved learning work from this browser? This cannot be undone."));
    if (!confirmClear()) return;
    if (clearPortfolio(this.props.storage) === "failed") {
      this.setState({ clearFailed: true });
      return;
    }
    createDrafts(this.props.draftStorage ?? tabStorage(), this.props.demoMode ? "demo" : "portfolio").clearAll();
    this.reload();
  };

  readonly reload = (): void => {
    (this.props.reload ?? (() => { window.location.reload(); }))();
  };

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const stored = readStoredOriginals(this.props.storage);
    return (
      <RootErrorScreen
        canClear={this.props.storage !== undefined}
        clearFailed={this.state.clearFailed}
        demoMode={this.props.demoMode === true}
        hasCopy={stored.backup !== null}
        hasData={stored.current !== null}
        onClear={this.clearAndReload}
        onDownload={this.downloadStored}
        onReload={this.reload}
      />
    );
  }
}

function RootErrorScreen(props: Readonly<{
  canClear: boolean;
  clearFailed: boolean;
  demoMode: boolean;
  hasCopy: boolean;
  hasData: boolean;
  onClear: () => void;
  onDownload: (which: "current" | "backup") => void;
  onReload: () => void;
}>): ReactElement {
  return (
    <main className="mm-failure mm-failure--page">
      <div role="alert">
        <h1>Musica Mathematica could not start</h1>
        <p>Reload the page first. Your saved work has not been changed.{props.hasData ? " If this page comes back, download your work before you clear it." : ""}</p>
        {props.clearFailed ? <p className="mm-notice">The saved work could not be removed. You can remove it in the browser's settings for this site.</p> : null}
      </div>
      <div className="mm-confirm__actions">
        <button className="mm-primary-action" onClick={props.onReload} type="button">Reload</button>
        {props.hasData ? <button className="mm-secondary-action" onClick={() => { props.onDownload("current"); }} type="button">Download saved data</button> : null}
        {props.hasCopy ? <button className="mm-secondary-action" onClick={() => { props.onDownload("backup"); }} type="button">Download the kept copy</button> : null}
        {props.canClear ? <button className="mm-text-action" onClick={props.onClear} type="button">{props.demoMode ? "Reset demo data and reload" : "Clear local work and reload"}</button> : null}
      </div>
    </main>
  );
}
