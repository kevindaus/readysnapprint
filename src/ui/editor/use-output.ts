import { useEffect, useState } from "react";
import { generatePdf, type PdfResult } from "../../core/pdf-engine";
import type { FieldValues, OutputMode } from "../../core/types";
import { loadFont } from "../../platform/fonts";
import { listPrinters, printPdf, type SystemPrinter } from "../../platform/printing";
import { attempt, useApp } from "../app-store";
import { useEditor } from "../editor-store";

export async function buildPdf(records: FieldValues[], mode: OutputMode): Promise<PdfResult> {
  const { template, fields, background } = useEditor.getState();
  if (!template) throw new Error("Open a form first.");
  const { settings, printerProfiles } = useApp.getState();
  const calibration = printerProfiles.find((p) => p.id === settings.printerProfileId);
  return generatePdf({
    title: template.name,
    paper: { widthMm: template.paperWidthMm, heightMm: template.paperHeightMm },
    fields,
    records,
    mode,
    background: background?.bytes ?? null,
    ...(calibration ? { calibration } : {}),
    loadFont,
  });
}

/** Printer choice shared by the Print and CSV batch tabs. */
export function usePrinters() {
  const { settings, set, printerProfiles } = useApp();
  const [printers, setPrinters] = useState<SystemPrinter[]>([]);
  const [printer, setPrinter] = useState("");
  const profile = printerProfiles.find((p) => p.id === settings.printerProfileId);

  useEffect(() => {
    void attempt(listPrinters).then((list) => setPrinters(list ?? []));
  }, []);
  useEffect(() => {
    const has = (name: string | null | undefined) => printers.some((p) => p.name === name);
    const linked = profile?.systemPrinter;
    if (has(linked)) setPrinter(linked!);
    else setPrinter((current) => (has(current) ? current : (printers.find((p) => p.isDefault) ?? printers[0])?.name ?? ""));
  }, [printers, profile?.systemPrinter]);

  const print = async (pdf: Uint8Array, copies: number) => {
    const { template } = useEditor.getState();
    if (!template) return;
    await printPdf({
      pdf,
      printer: printer || null,
      copies,
      title: template.name,
      paper: { widthMm: template.paperWidthMm, heightMm: template.paperHeightMm },
    });
  };

  return { printers, printer, setPrinter, profile, profiles: printerProfiles, setProfile: (id: string) => set("printerProfileId", id), print };
}
