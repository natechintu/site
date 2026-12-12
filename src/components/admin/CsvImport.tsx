import { useRef, useState } from "react";
import { AnimatePresence } from "motion/react";
import { Check, FileUp, Upload } from "lucide-react";

import { importCustomers } from "@/lib/api/admin.functions";
import { EditorModal } from "./EditorModal";
import { Badge, Button, ErrorNote, Field, Select, SuccessNote, Toggle } from "./ui";

/**
 * Minimal RFC-4180 CSV parser — handles quoted fields, escaped quotes and
 * embedded commas/newlines. Written inline rather than pulling in a
 * dependency for one screen.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
      continue;
    }
    if (c === '"') inQuotes = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((v) => v.trim() !== "")) rows.push(row);
  return rows;
}

/** Guess which column is which, so most exports need no mapping at all. */
function guessColumn(headers: string[], candidates: string[]): number {
  const norm = headers.map((h) => h.toLowerCase().replace(/[^a-z]/g, ""));
  for (const cand of candidates) {
    const i = norm.findIndex((h) => h === cand);
    if (i >= 0) return i;
  }
  for (const cand of candidates) {
    const i = norm.findIndex((h) => h.includes(cand));
    if (i >= 0) return i;
  }
  return -1;
}

type Mapping = { name: number; email: number; phone: number; notes: number };

export function CsvImport({ onDone }: { onDone: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<string[][] | null>(null);
  const [hasHeader, setHasHeader] = useState(true);
  const [map, setMap] = useState<Mapping>({ name: -1, email: -1, phone: -1, notes: -1 });
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setRows(null);
    setError(null);
    setResult(null);
    setMap({ name: -1, email: -1, phone: -1, notes: -1 });
    if (inputRef.current) inputRef.current.value = "";
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setResult(null);
    try {
      const text = await file.text();
      const parsed = parseCsv(text);
      if (parsed.length === 0) throw new Error("That file looks empty.");
      setRows(parsed);
      const headers = parsed[0];
      setMap({
        name: guessColumn(headers, ["name", "fullname", "customer", "client"]),
        email: guessColumn(headers, ["email", "emailaddress", "mail"]),
        phone: guessColumn(headers, ["phone", "mobile", "cell", "telephone"]),
        notes: guessColumn(headers, ["notes", "note", "comment", "comments"]),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read that file.");
    }
  };

  const headers = rows?.[0] ?? [];
  const dataRows = rows ? (hasHeader ? rows.slice(1) : rows) : [];

  const buildRows = () =>
    dataRows
      .map((r) => ({
        name: (map.name >= 0 ? r[map.name] : "")?.trim() ?? "",
        email: (map.email >= 0 ? r[map.email] : "")?.trim() ?? "",
        phone: (map.phone >= 0 ? r[map.phone] : "")?.trim() ?? "",
        notes: (map.notes >= 0 ? r[map.notes] : "")?.trim() || undefined,
      }))
      // A customer without an email can't be de-duplicated, so skip those
      // rather than creating unmergeable duplicates.
      .filter((r) => r.name && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(r.email));

  const valid = buildRows();
  const skipped = dataRows.length - valid.length;

  const doImport = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await importCustomers({ data: { rows: valid } });
      setResult(`Imported ${res.created} new, updated ${res.updated} existing.`);
      setRows(null);
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  };

  const selects: { key: keyof Mapping; label: string; required?: boolean }[] = [
    { key: "name", label: "Name", required: true },
    { key: "email", label: "Email", required: true },
    { key: "phone", label: "Phone" },
    { key: "notes", label: "Notes" },
  ];

  return (
    <>
      <Button
        onClick={() => {
          reset();
          setOpen(true);
        }}
      >
        <FileUp className="h-3.5 w-3.5" /> Import CSV
      </Button>

      {/* The shared dialog shell, so this matches every other create/edit
          dialog: header, scrolling body, and the actions in a footer bar. */}
      <EditorModal
        open={open}
        onClose={() => setOpen(false)}
        width="lg"
        title="Import customers"
        footer={
          <>
            <Button onClick={() => setOpen(false)}>{rows ? "Cancel" : "Close"}</Button>
            {rows && (
              <Button
                variant="primary"
                loading={busy}
                disabled={valid.length === 0}
                onClick={doImport}
              >
                <Check className="h-3.5 w-3.5" /> Import {valid.length}
              </Button>
            )}
          </>
        }
      >
        <p className="text-[12.5px] leading-relaxed text-muted-foreground">
          Upload a CSV from your old system. Matching emails are updated, not duplicated — so
          re-running the same file is safe.
        </p>

        <input
          ref={inputRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => onFile(e.target.files?.[0])}
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="flex w-full flex-col items-center gap-2 rounded-[14px] border border-dashed border-[var(--line-3)] bg-[var(--fill-1)] px-6 py-8 text-center transition-colors hover:border-primary/40 hover:bg-[var(--fill-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--card)] text-foreground shadow-[var(--edge-light)] ring-1 ring-inset ring-[var(--line-2)]">
            <Upload className="h-4 w-4" />
          </span>
          <span className="text-[13px] font-medium text-foreground">
            {rows ? "Choose a different file" : "Choose a CSV file"}
          </span>
          <span className="text-[11.5px] text-muted-foreground">
            Works with exports from most booking tools
          </span>
        </button>

        <AnimatePresence>
          {error && <ErrorNote key="error">{error}</ErrorNote>}
          {result && <SuccessNote key="result">{result}</SuccessNote>}
        </AnimatePresence>

        {rows && (
          <>
            <div className="border-t border-[var(--line-1)] pt-4">
              <h3 className="text-[13.5px] font-semibold text-foreground">Match the columns</h3>
              <p className="mt-0.5 text-[12px] text-muted-foreground">
                Guessed from the file's headings. Name and email are required.
              </p>
            </div>

            <Toggle
              checked={hasHeader}
              onChange={setHasHeader}
              label="First row is a header"
            />

            <div className="grid gap-4 sm:grid-cols-2">
              {selects.map((s) => (
                <Field key={s.key} label={`${s.label}${s.required ? " *" : ""}`}>
                  <Select
                    value={map[s.key]}
                    onChange={(e) => setMap({ ...map, [s.key]: Number(e.target.value) })}
                  >
                    <option value={-1}>— none —</option>
                    {headers.map((h, i) => (
                      <option key={i} value={i}>
                        {hasHeader ? h || `Column ${i + 1}` : `Column ${i + 1}`}
                      </option>
                    ))}
                  </Select>
                </Field>
              ))}
            </div>

            {/* What will actually be sent, before anything is written. */}
            <div className="overflow-hidden rounded-[12px] ring-1 ring-inset ring-[var(--line-1)]">
              <div className="flex flex-wrap items-center gap-2 border-b border-[var(--line-1)] bg-[var(--fill-1)] px-3.5 py-2.5">
                <Badge tone={valid.length ? "success" : "neutral"}>
                  {valid.length} ready to import
                </Badge>
                {skipped > 0 && (
                  <span className="text-[11.5px] text-muted-foreground">
                    {skipped} skipped (missing name or valid email)
                  </span>
                )}
              </div>
              {valid.length === 0 ? (
                <p className="px-3.5 py-3 text-[12px] text-muted-foreground">
                  No rows have both a name and a valid email yet. Check the column matches above.
                </p>
              ) : (
                valid.slice(0, 3).map((r, i) => (
                  <div
                    key={i}
                    className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 border-b border-[var(--line-1)] px-3.5 py-2 last:border-0"
                  >
                    <span className="truncate text-[12.5px] font-medium text-foreground">{r.name}</span>
                    <span className="tnum text-[11.5px] text-muted-foreground">{r.phone}</span>
                    <span className="col-span-2 truncate text-[11.5px] text-muted-foreground">
                      {r.email}
                    </span>
                  </div>
                ))
              )}
              {valid.length > 3 && (
                <p className="border-t border-[var(--line-1)] px-3.5 py-2 text-[11.5px] text-muted-foreground">
                  …and {valid.length - 3} more.
                </p>
              )}
            </div>
          </>
        )}
      </EditorModal>
    </>
  );
}
