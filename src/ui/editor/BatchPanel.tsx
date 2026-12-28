import { useMemo, useState } from "react";
import { batchFileName, csvToRecords, guessMapping, parseCsv, type ColumnMapping, type CsvData } from "../../core/csv";
import type { PdfWarning } from "../../core/pdf-engine";
import type { FieldValues, OutputMode } from "../../core/types";
import { pickCsv, pickFolder, savePdfAs, writeToFolder } from "../../platform/files";
import { attempt, useApp } from "../app-store";
import { Select } from "../controls";
import { useEditor } from "../editor-store";
import { ModeChoice, PrinterChoice, Warnings } from "./OutputOptions";
import { buildPdf, usePrinters } from "./use-output";

export function BatchPanel() {
  const { template, fields, values } = useEditor();
  const { notify } = useApp();
  const output = usePrinters();
  const [csv, setCsv] = useState<(CsvData & { name: string }) | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [nameColumn, setNameColumn] = useState("");
  const [mode, setMode] = useState<OutputMode>("overlay");
  const [busy, setBusy] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<PdfWarning[]>([]);
  const [shownRow, setShownRow] = useState(0);
  const fillable = fields.filter((f) => f.dataType !== "signature");

  const records = useMemo<FieldValues[]>(
    () => (csv ? csvToRecords(fields, csv.rows, mapping, values) : []),
    [csv, fields, mapping, values],
  );

  if (!template) return null;
  if (!fillable.length) return <p className="text-muted">This form has no fields yet. Add them in the Fields tab first.</p>;

  const choose = () =>
    attempt(async () => {
      const file = await pickCsv();
      if (!file) return;
      const data = parseCsv(new TextDecoder().decode(file.bytes));
      setCsv({ ...data, name: file.name });
      setMapping(guessMapping(fillable, data.headers));
      setNameColumn("");
      setWarnings([]);
      setShownRow(0);
    });

  const run = async (message: string, task: () => Promise<void>) => {
    setBusy(message);
    await attempt(task);
    setBusy(null);
  };
  const buildAll = async () => {
    const result = await buildPdf(records, mode);
    setWarnings(result.warnings);
    return result;
  };

  if (!csv) {
    return (
      <div className="grid gap-3">
        <h2 className="font-semibold">Fill one page per CSV row</h2>
        <p className="text-muted">The first row must hold column names. Columns that match a field's name are linked for you:</p>
        <p className="rounded border border-line bg-sheet p-2 break-words select-text">{fillable.map((f) => f.key).join(", ")}</p>
        <button className="btn btn-main" onClick={() => void choose()}>Open a CSV file</button>
      </div>
    );
  }

  const mapped = Object.keys(mapping).length;
  const pages = `${records.length} ${records.length === 1 ? "page" : "pages"}`;
  const columns = [["", "Same on every page"], ...csv.headers.map((h) => [h, h] as const)] as const;

  return (
    <div className="grid gap-5">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0"><span className="block truncate font-semibold">{csv.name}</span>{pages}, {mapped} of {fillable.length} fields linked</p>
        <button className="btn shrink-0" onClick={() => void choose()}>Change</button>
      </div>
      <section className="grid gap-2">
        <h2 className="font-semibold">Which column fills each field</h2>
        {fillable.map((f) => (
          <Select key={f.id} label={f.label} value={mapping[f.id] ?? ""} options={columns}
            onChange={(column) => {
              const { [f.id]: _, ...rest } = mapping;
              setMapping(column ? { ...rest, [f.id]: column } : rest);
            }} />
        ))}
        <p className="text-muted">Fields set to “Same on every page” use what you typed in the Fill tab.</p>
        <div className="flex items-center gap-2">
          <button className="btn" onClick={() => {
            // Shown through the Fill values, so unmapped fields keep what was typed there.
            useEditor.getState().mergeValues(records[shownRow]!);
            notify(`Row ${shownRow + 1} is shown on the form.`);
            setShownRow((shownRow + 1) % records.length);
          }}>
            Show row {shownRow + 1} on the form
          </button>
        </div>
      </section>
      <ModeChoice mode={mode} onChange={setMode} />
      <PrinterChoice mode={mode} output={output} />
      <Warnings warnings={warnings} showPage />
      <Select label="Name separate files by" value={nameColumn} onChange={setNameColumn}
        options={[["", "Row number only"], ...csv.headers.map((h) => [h, h] as const)]} />
      <div className="grid gap-2">
        <button className="btn" disabled={!!busy || !mapped} onClick={() => void run("Checking…", async () => {
          const { warnings: found } = await buildAll();
          if (!found.length) notify(`All ${pages} fit their boxes.`);
        })}>
          Check every row
        </button>
        <button className="btn btn-main" disabled={!!busy || !mapped || !output.printers.length}
          onClick={() => void run("Printing…", async () => {
            await output.print((await buildAll()).bytes, 1);
            notify(`Sent ${pages} to ${output.printer} at actual size.`);
          })}>
          Print {pages}
        </button>
        <button className="btn" disabled={!!busy || !mapped} onClick={() => void run("Saving…", async () => {
          const name = await savePdfAs(`${template.name} batch`, (await buildAll()).bytes);
          if (name) notify(`Saved ${name} with ${pages}.`);
        })}>
          Save as one PDF
        </button>
        <button className="btn" disabled={!!busy || !mapped} onClick={() => void run("Saving…", async () => {
          const folder = await pickFolder();
          if (!folder) return;
          const found: PdfWarning[] = [];
          for (const [i, record] of records.entries()) {
            setBusy(`Saving ${i + 1} of ${records.length}…`);
            const { bytes, warnings: list } = await buildPdf([record], mode);
            found.push(...list.map((w) => ({ ...w, page: i + 1 })));
            await writeToFolder(folder, batchFileName(i, records.length, csv.rows[i]?.[nameColumn] ?? ""), bytes);
          }
          setWarnings(found);
          notify(`Saved ${records.length} PDF files.`);
        })}>
          Save as separate PDFs
        </button>
        {busy && <p role="status" className="text-muted">{busy}</p>}
      </div>
    </div>
  );
}
