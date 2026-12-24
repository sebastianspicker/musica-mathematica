import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ImportPreview, type ImportPreviewView, type ImportRow } from "./ImportPreview";

const side = { stage: "explain", runs: 3, updatedAt: "2026-12-12T12:00:00.000Z" } as const;
const row = (change: Partial<ImportRow> = {}): ImportRow => ({ key: "a:b", title: "From BPM to period", kind: "add", selected: true, incoming: side, ...change });
const render = (view: Partial<ImportPreviewView>): string => renderToStaticMarkup(<ImportPreview
  rows={[row()]} notes={[]} issues={[]} otherLessons={0} message={null} currentDownload="not-needed" {...view}
  onToggleLesson={vi.fn()} onDownloadCurrent={vi.fn()} onFileKeptChange={vi.fn()} onConfirm={vi.fn()} onCancel={vi.fn()}
/>);

describe("ImportPreview", () => {
  it("labels a ticked checkbox with the lesson and shows both versions", () => {
    const markup = render({ rows: [row({ kind: "continues", current: { stage: "compare", runs: 1, updatedAt: "2026-12-20T12:00:00.000Z" } })] });
    expect(markup).toMatch(/<label><input type="checkbox" checked=""\/> From BPM to period<\/label>/);
    expect(markup).toContain("In the file: Explain, 3 runs, last changed 12 Dec 2026");
    expect(markup).toContain("Here: Compare, 1 run, last changed 20 Dec 2026");
    expect(markup).not.toContain("disabled");
  });

  it("leaves a conflict unticked, and names the consequence once it is ticked", () => {
    const open = render({ rows: [row({ kind: "conflict", selected: false, current: side })] });
    expect(open).not.toContain("checked");
    expect(open).not.toContain("Replaces your version here,");
    expect(open).toContain('disabled="">Import</button>');
    expect(render({ rows: [row({ kind: "conflict", current: side })] })).toContain("Replaces your version here,");
  });

  it("offers no choice for a lesson that is already here", () => {
    const markup = render({ rows: [row({ kind: "same", selected: false, current: side })], otherLessons: 2 });
    expect(markup).not.toContain("<input");
    expect(markup).toContain("From BPM to period: already here.");
    expect(markup).toContain("2 lessons that are only in this browser stay as they are.");
  });

  it("asks for the download before a replacement that could not be copied", () => {
    const rows = [row({ kind: "conflict", current: side })];
    const needed = render({ rows, currentDownload: "needed" });
    expect(needed).toContain("Download current version");
    expect(needed).not.toContain("I have the file");
    expect(needed).toContain('disabled="">Import</button>');
    const started = render({ rows, currentDownload: "started" });
    expect(started).toContain("I have the file");
    expect(started).toContain('disabled="">Import</button>');
    expect(render({ rows, currentDownload: "confirmed" })).not.toContain("disabled");
    expect(render({ currentDownload: "needed" })).not.toContain("Download current version");
  });

  it("shows any text of the file as text", () => {
    const markup = render({ rows: [row({ title: "<script>alert(1)</script>" })], issues: ["<img src=x>"], notes: ["<b>note</b>"], message: "<i>message</i>" });
    expect(markup).not.toMatch(/<(script|img|b|i)[ >]/);
    expect(markup).toContain("&lt;script&gt;");
  });
});
