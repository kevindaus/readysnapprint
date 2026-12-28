import fontkit from "@pdf-lib/fontkit";
import {
  PDFDocument,
  PrintScaling,
  concatTransformationMatrix,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setCharacterSpacing,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";
import {
  checkMark,
  checkMarkStrokeMm,
  isChecked,
  layoutText,
  type Measure,
} from "./text-layout";
import { NO_CALIBRATION, calibrationMatrix, paperToPdf, type Calibration } from "./transform";
import type { FieldValues, FontFamily, OutputMode, TemplateField } from "./types";
import { mmToPt } from "./units";

export type FontLoader = (family: FontFamily, bold: boolean) => Promise<Uint8Array>;

export interface PdfRequest {
  title: string;
  paper: { widthMm: number; heightMm: number };
  fields: TemplateField[];
  /** One entry per page. */
  records: FieldValues[];
  mode: OutputMode;
  /** JPEG or PNG of the flattened form. Used in digital mode only. */
  background?: Uint8Array | null;
  /** Printer correction. Used in overlay mode only. */
  calibration?: Calibration;
  loadFont: FontLoader;
}

export interface PdfWarning {
  page: number;
  field: string;
  problem: string;
}

export interface PdfResult {
  bytes: Uint8Array;
  warnings: PdfWarning[];
}

const INK = rgb(0, 0, 0);

interface EmbeddedFont {
  font: PDFFont;
  measure: Measure;
  glyphs: Set<number>;
}

const isPng = (bytes: Uint8Array) => bytes[0] === 0x89 && bytes[1] === 0x50;

/** Marks the file so that viewers default to "Actual size" and the matching tray. */
export function lockPrintScale(doc: PDFDocument) {
  const preferences = doc.catalog.getOrCreateViewerPreferences();
  preferences.setPrintScaling(PrintScaling.None);
  preferences.setPickTrayByPDFSize(true);
}

function drawField(
  page: PDFPage,
  field: TemplateField,
  value: string,
  embedded: EmbeddedFont | undefined,
  paperHeightMm: number,
): string[] {
  if (field.dataType === "signature") return [];
  if (field.dataType === "checkbox") {
    if (!isChecked(value)) return [];
    for (const [x1, y1, x2, y2] of checkMark(field)) {
      page.drawLine({
        start: paperToPdf(x1, y1, paperHeightMm),
        end: paperToPdf(x2, y2, paperHeightMm),
        thickness: mmToPt(checkMarkStrokeMm(field)),
        color: INK,
      });
    }
    return [];
  }
  if (!embedded) return [];

  const { font, measure, glyphs } = embedded;
  const layout = layoutText(field, value, measure);
  page.pushOperators(pushGraphicsState(), setCharacterSpacing(field.letterSpacingPt));
  for (const line of layout.lines) {
    page.drawText(line.text, {
      ...paperToPdf(line.xMm, line.baselineYMm, paperHeightMm),
      size: layout.fontSizePt,
      font,
      color: INK,
    });
  }
  page.pushOperators(popGraphicsState());

  const problems: string[] = [];
  if (layout.overflows) problems.push("is too long for its box");
  const text = layout.lines.map((l) => l.text).join("");
  if (field.maxChars && [...text].length > field.maxChars) {
    problems.push(`is longer than ${field.maxChars} characters`);
  }
  const missing = [...new Set(text)].filter((ch) => !glyphs.has(ch.codePointAt(0)!));
  if (missing.length) problems.push(`has characters the font cannot print: ${missing.join(" ")}`);
  return problems;
}

export async function generatePdf(request: PdfRequest): Promise<PdfResult> {
  const { paper, fields, records, mode } = request;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(request.title);
  doc.setCreator("ReadySnapPrint");
  lockPrintScale(doc);

  const fonts = new Map<string, EmbeddedFont>();
  const fontKey = (f: TemplateField) => `${f.fontFamily}:${f.bold}`;
  for (const field of fields) {
    if (field.dataType === "checkbox" || field.dataType === "signature") continue;
    const key = fontKey(field);
    if (fonts.has(key) || !records.some((r) => r[field.id]?.trim())) continue;
    const font = await doc.embedFont(await request.loadFont(field.fontFamily, field.bold), {
      subset: true,
      // Ligatures would merge characters that letter spacing must keep apart.
      features: { liga: false, clig: false },
    });
    fonts.set(key, {
      font,
      measure: (text) => font.widthOfTextAtSize(text, 1),
      glyphs: new Set(font.getCharacterSet()),
    });
  }

  let image: PDFImage | undefined;
  if (mode === "digital" && request.background) {
    image = isPng(request.background)
      ? await doc.embedPng(request.background)
      : await doc.embedJpg(request.background);
  }

  // Calibration compensates for a physical printer, so it never touches digital files.
  const calibration = mode === "overlay" ? (request.calibration ?? NO_CALIBRATION) : NO_CALIBRATION;
  const matrix = calibrationMatrix(calibration, paper.heightMm);
  const width = mmToPt(paper.widthMm);
  const height = mmToPt(paper.heightMm);

  const warnings: PdfWarning[] = [];
  records.forEach((record, index) => {
    // addPage sets the MediaBox, and the other page boxes default to it: no margins.
    const page = doc.addPage([width, height]);
    if (image) page.drawImage(image, { x: 0, y: 0, width, height });
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...matrix));
    for (const field of fields) {
      const value = record[field.id] ?? "";
      const embedded = fonts.get(fontKey(field));
      for (const problem of drawField(page, field, value, embedded, paper.heightMm)) {
        warnings.push({ page: index + 1, field: field.label, problem });
      }
    }
    page.pushOperators(popGraphicsState());
  });

  // Object streams are fine for viewers but some printers' built-in readers reject them.
  const bytes = await doc.save({ useObjectStreams: false });
  return { bytes, warnings };
}

