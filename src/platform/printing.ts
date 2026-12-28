import { invoke } from "@tauri-apps/api/core";

export interface SystemPrinter {
  name: string;
  isDefault: boolean;
}

export const listPrinters = () => invoke<SystemPrinter[]>("list_printers");

export interface PrintJob {
  pdf: Uint8Array;
  printer: string | null;
  copies: number;
  title: string;
  paper: { widthMm: number; heightMm: number };
}

/** Sends a PDF straight to the printer at 100% scale. */
export const printPdf = ({ pdf, printer, copies, title, paper }: PrintJob) =>
  invoke<void>("print_pdf", pdf, {
    headers: {
      "x-print-options": encodeURIComponent(
        JSON.stringify({
          printer, copies, title, paperWidthMm: paper.widthMm, paperHeightMm: paper.heightMm,
        }),
      ),
    },
  });
