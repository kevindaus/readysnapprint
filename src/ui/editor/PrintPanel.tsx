import { useEffect, useRef, useState } from "react";
import type { OutputMode } from "../../core/types";
import type { PdfResult } from "../../core/pdf-engine";
import { savePdfAs } from "../../platform/files";
import { openPdf, renderPdfPage } from "../../platform/raster";
import { attempt, messageOf, useApp } from "../app-store";
import { NumberInput } from "../controls";
import { useEditor } from "../editor-store";
import { ModeChoice, PrinterChoice, Warnings } from "./OutputOptions";
import { buildPdf, usePrinters } from "./use-output";

export function PrintPanel() {
  const { template, fields, values, background } = useEditor();
  const { notify } = useApp();
  const output = usePrinters();
  const [mode, setMode] = useState<OutputMode>("overlay");
  const [copies, setCopies] = useState(1);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PdfResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  // Everything below, preview included, uses this one file. What is shown is what prints.
  useEffect(() => {
    let current = true;
    setResult(null);
    setProblem(null);
    buildPdf([values], mode).then(
      (r) => current && setResult(r),
      (e: unknown) => current && setProblem(messageOf(e)),
    );
    return () => {
      current = false;
    };
  }, [values, fields, mode, background, output.profile]);

  if (!template) return null;
  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    await attempt(task);
    setBusy(false);
  };

  return (
    <div className="grid gap-5">
      <ModeChoice mode={mode} onChange={setMode} />
      {result && <PdfPreview bytes={result.bytes} />}
      {problem && <p role="alert" className="text-alarm">{problem}</p>}
      {result && <Warnings warnings={result.warnings} />}
      <PrinterChoice mode={mode} output={output} />
      <NumberInput label="Copies" value={copies} min={1} max={999} decimals={0} onChange={(n) => setCopies(Math.round(n))} />
      <div className="grid gap-2">
        <button className="btn btn-main" disabled={!result || busy || !output.printers.length}
          onClick={() => void run(async () => {
            await output.print(result!.bytes, copies);
            notify(`Sent to ${output.printer} at actual size.`);
          })}>
          Print
        </button>
        <button className="btn" disabled={!result || busy}
          onClick={() => void run(async () => {
            const name = await savePdfAs(mode === "overlay" ? `${template.name} (text only)` : template.name, result!.bytes);
            if (name) notify(`Saved ${name}.`);
          })}>
          Save PDF
        </button>
      </div>
      <p className="text-muted">
        If you print a saved PDF from another app, choose “Actual size” or 100% there. “Fit to page” moves the text.
      </p>
    </div>
  );
}

/** Renders the finished file itself, not the editor's drawing of it. */
function PdfPreview({ bytes }: { bytes: Uint8Array }) {
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let current = true;
    void attempt(async () => {
      const doc = await openPdf(bytes);
      const { canvas } = await renderPdfPage(doc, 1, 110);
      if (current) {
        canvas.className = "mx-auto max-h-80 max-w-full shadow-md";
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", "Preview of the finished page");
        holder.current?.replaceChildren(canvas);
      }
      await doc.loadingTask.destroy();
    });
    return () => {
      current = false;
    };
  }, [bytes]);
  return <div ref={holder} className="grid min-h-24 place-items-center bg-desk p-3" />;
}
