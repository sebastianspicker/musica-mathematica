import { maximumRawPortfolioJsonBytes } from "../../learning/portfolio/schema";

export type ImportFileText =
  | Readonly<{ status: "read"; raw: string }>
  | Readonly<{ status: "too-large" | "empty" | "unreadable" }>;

/** Checks the size before the browser loads the file into memory. */
export async function readImportFile(file: Pick<File, "size" | "text">): Promise<ImportFileText> {
  if (file.size === 0) return { status: "empty" };
  if (file.size > maximumRawPortfolioJsonBytes) return { status: "too-large" };
  try {
    return { status: "read", raw: await file.text() };
  } catch {
    return { status: "unreadable" };
  }
}
