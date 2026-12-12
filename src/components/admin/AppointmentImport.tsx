import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Upload,
} from "lucide-react";

import { importAppointments } from "@/lib/api/appointments.functions";
import { EditorModal } from "./EditorModal";
import { Badge, Button, ErrorNote } from "./ui";
import {
  COLUMNS,
  readAppointmentCsv,
  toImportRow,
  type ImportRow,
  type ParsedFile,
} from "@/lib/csv-import";

/**
 * Bring past jobs in from a CSV export.
 *
 * Parsing happens in the browser so the file itself never leaves the machine;
 * only the parsed rows are sent. Every import is previewed first (a dry run
 * that writes nothing), because a bad column mapping across 500 rows is far
 * easier to prevent than to unpick.
 */

type Parsed = ParsedFile;

export function AppointmentImport({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => Promise<void> | void;
}) {
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{
    created: number;
    skipped: number;
    problems: string[];
    dryRun: boolean;
  } | null>(null);

  const reset = () => {
    setParsed(null);
    setError(null);
    setResult(null);
  };

  const onFile = async (file: File) => {
    reset();
    try {
      setParsed(readAppointmentCsv(await file.text()));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read that file.");
    }
  };

  const send = async (dryRun: boolean) => {
    if (!parsed) return;
    setBusy(true);
    setError(null);
    try {
      const rows = parsed.rows.map(toImportRow).filter((r): r is ImportRow => r !== null);
      if (rows.length === 0) {
        throw new Error("No rows had a date that could be read.");
      }
      const res = await importAppointments({ data: { dryRun, rows } });
      setResult(res);
      if (!dryRun) await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The import failed.");
    } finally {
      setBusy(false);
    }
  };

  const downloadTemplate = () => {
    const header = COLUMNS.map(([c]) => c).join(",");
    const example =
      "2026-07-14,10:00,Jane Doe,jane@example.com,705-555-0100,Diamond,Pet hair removal;Hand carnauba wax,mobile,12 Example St,2019 Honda Civic,190,20,completed,Repeat customer";
    const url = URL.createObjectURL(
      new Blob([`${header}\n${example}\n`], { type: "text/csv" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "appointment-import-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <EditorModal
      open={open}
      width="lg"
      onClose={() => {
        reset();
        onClose();
      }}
      title="Import past jobs"
      footer={
        <>
          <Button
            onClick={() => {
              reset();
              onClose();
            }}
          >
            Close
          </Button>
          {parsed && !result?.created && (
            <Button loading={busy} onClick={() => send(true)}>
              Preview
            </Button>
          )}
          {parsed && (
            <Button variant="primary" loading={busy} onClick={() => send(false)}>
              <Upload className="h-3.5 w-3.5" /> Import {parsed.rows.length} rows
            </Button>
          )}
        </>
      }
    >
      <p className="text-[12.5px] leading-relaxed text-muted-foreground">
        Bring in history from a spreadsheet or another booking system. Column names are matched
        automatically, so an export that calls it "Customer" or "Price" still works. Rows land as
        completed and paid, and they occupy their slot so old dates don't look free.
      </p>

      {/* Three steps, in the order they happen: pick a file, preview, import.
          The preview is a dry run that writes nothing. */}
      <ol className="grid grid-cols-3 gap-1.5 rounded-[14px] bg-[var(--fill-2)] p-1.5 ring-1 ring-inset ring-[var(--line-1)]">
        {[
          { label: "Choose a file", done: !!parsed },
          { label: "Preview", done: !!result },
          { label: "Import", done: !!result && !result.dryRun },
        ].map((s, i) => (
          <li
            key={s.label}
            className="flex items-center gap-2 rounded-[10px] bg-[var(--card)] px-2.5 py-2 shadow-[var(--edge-light)] ring-1 ring-inset ring-[var(--line-1)]"
          >
            <span
              className={`tnum flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                s.done
                  ? "bg-primary text-primary-foreground"
                  : "bg-[var(--fill-2)] text-muted-foreground ring-1 ring-inset ring-[var(--line-2)]"
              }`}
            >
              {s.done ? <Check className="h-3 w-3" strokeWidth={3} /> : i + 1}
            </span>
            <span className="truncate text-[12px] font-medium text-foreground">{s.label}</span>
          </li>
        ))}
      </ol>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
        <label className="flex flex-1 cursor-pointer items-center gap-3 rounded-[14px] border border-dashed border-[var(--line-3)] bg-[var(--fill-1)] px-4 py-3.5 transition-colors hover:border-primary/40 hover:bg-[var(--fill-2)] focus-within:ring-2 focus-within:ring-primary/60">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--card)] text-foreground shadow-[var(--edge-light)] ring-1 ring-inset ring-[var(--line-2)]">
            <FileSpreadsheet className="h-4 w-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-[13px] font-medium text-foreground">
              {parsed ? "Choose a different CSV" : "Choose a CSV"}
            </span>
            <span className="block text-[11.5px] text-muted-foreground">
              Read on this computer; only the rows are sent
            </span>
          </span>
          <input
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onFile(f);
              e.target.value = "";
            }}
          />
        </label>
        <Button variant="ghost" className="self-start sm:self-center" onClick={downloadTemplate}>
          <Download className="h-3.5 w-3.5" /> Download template
        </Button>
      </div>

      {error && <ErrorNote>{error}</ErrorNote>}

      <AnimatePresence mode="wait">
        {parsed && !result && (
          <motion.div
            key="preview"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="overflow-hidden rounded-[12px] ring-1 ring-inset ring-[var(--line-1)]"
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--line-1)] bg-[var(--fill-1)] px-3.5 py-2.5">
              <Badge tone="accent">
                {parsed.rows.length} row{parsed.rows.length === 1 ? "" : "s"} read
              </Badge>
              {parsed.unmapped.length > 0 && (
                <span className="text-[11.5px] text-muted-foreground">
                  Ignored columns: {parsed.unmapped.join(", ")}
                </span>
              )}
            </div>
            <div className="max-h-48 overflow-auto">
              <table className="w-full min-w-[420px] border-separate border-spacing-0 text-left">
                <thead>
                  <tr>
                    <th className="sticky top-0 border-b border-[var(--line-1)] bg-[var(--card)] px-3.5 py-2 text-[11.5px] font-medium text-muted-foreground">
                      Date
                    </th>
                    <th className="sticky top-0 border-b border-[var(--line-1)] bg-[var(--card)] px-3.5 py-2 text-[11.5px] font-medium text-muted-foreground">
                      Name
                    </th>
                    <th className="sticky top-0 border-b border-[var(--line-1)] bg-[var(--card)] px-3.5 py-2 text-[11.5px] font-medium text-muted-foreground">
                      Service
                    </th>
                    <th className="sticky top-0 border-b border-[var(--line-1)] bg-[var(--card)] px-3.5 py-2 text-right text-[11.5px] font-medium text-muted-foreground">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody className="text-[12px] text-foreground [&>tr:last-child>td]:border-b-0">
                  {parsed.rows.slice(0, 6).map((r, i) => (
                    <tr key={i}>
                      <td className="tnum whitespace-nowrap border-b border-[var(--line-1)] px-3.5 py-2">
                        {r.date}
                      </td>
                      <td className="border-b border-[var(--line-1)] px-3.5 py-2">{r.name}</td>
                      <td className="border-b border-[var(--line-1)] px-3.5 py-2 text-muted-foreground">
                        {r.service || "—"}
                      </td>
                      <td className="tnum border-b border-[var(--line-1)] px-3.5 py-2 text-right">
                        {r.total || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {parsed.rows.length > 6 && (
              <p className="border-t border-[var(--line-1)] px-3.5 py-2 text-[11.5px] text-muted-foreground">
                …and {parsed.rows.length - 6} more.
              </p>
            )}
          </motion.div>
        )}

        {result && (
          <motion.div
            key="result"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] p-4"
          >
            <div className="flex items-start gap-3">
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                  result.problems.length
                    ? "bg-[color-mix(in_srgb,var(--warning)_14%,transparent)] text-[var(--warning)]"
                    : "bg-[color-mix(in_srgb,var(--success)_14%,transparent)] text-[var(--success)]"
                }`}
              >
                {result.problems.length ? (
                  <AlertTriangle className="h-4 w-4" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
              </span>
              <div className="min-w-0">
                <p className="text-[13.5px] font-semibold text-foreground">
                  {result.dryRun
                    ? `Preview: ${result.created} row${result.created === 1 ? "" : "s"} would import`
                    : `Imported ${result.created} job${result.created === 1 ? "" : "s"}`}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {result.dryRun && <Badge>Nothing written yet</Badge>}
                  {result.skipped > 0 && <Badge>{result.skipped} already existed</Badge>}
                  {result.problems.length > 0 && (
                    <Badge tone="warning">
                      {result.problems.length} problem{result.problems.length === 1 ? "" : "s"}
                    </Badge>
                  )}
                </div>
              </div>
            </div>
            {result.problems.length > 0 && (
              <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto rounded-[10px] bg-[color-mix(in_srgb,var(--warning)_8%,transparent)] px-3 py-2.5 ring-1 ring-inset ring-[color-mix(in_srgb,var(--warning)_20%,transparent)]">
                {result.problems.map((p) => (
                  <li key={p} className="text-[11.5px] leading-relaxed text-foreground">
                    {p}
                  </li>
                ))}
              </ul>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <details className="group rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)]">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-[12.5px] font-medium text-foreground [&::-webkit-details-marker]:hidden">
          Which columns are understood?
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <ul className="space-y-1.5 border-t border-[var(--line-1)] px-3.5 py-3">
          {COLUMNS.map(([name, note]) => (
            <li key={name} className="text-[11.5px] leading-relaxed text-muted-foreground">
              <code className="rounded-md bg-[var(--fill-2)] px-1.5 py-px font-mono text-[11px] text-foreground">
                {name}
              </code>
              {note && ` — ${note}`}
            </li>
          ))}
        </ul>
      </details>
    </EditorModal>
  );
}
