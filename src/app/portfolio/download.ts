export const portfolioDownloadMimeType = "application/json";

/** Names a file by its content and the learner's local date; `kind` marks stored text saved as it is. */
export function portfolioFilename(now: Date, demoMode: boolean, kind?: "original" | "copy" | "older"): string {
  const two = (value: number): string => String(value).padStart(2, "0");
  const date = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  return `musica-mathematica-${demoMode ? "demo-" : ""}portfolio-${kind ? `${kind}-` : ""}${date}.json`;
}

export function downloadPortfolioJson(json: string, filename = portfolioFilename(new Date(), false)): void {
  const url = URL.createObjectURL(new Blob([json], { type: portfolioDownloadMimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  // A browser may read the file only after asking where to save it; revoking the address before that cancels the download.
  setTimeout(() => URL.revokeObjectURL(url), 40_000);
}
