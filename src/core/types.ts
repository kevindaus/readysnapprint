import { newId } from "./id";

export const DATA_TYPES = ["text", "date", "currency", "tin_id", "checkbox", "signature"] as const;
export type DataType = (typeof DATA_TYPES)[number];

export const FONT_FAMILIES = ["sans", "serif", "mono"] as const;
export type FontFamily = (typeof FONT_FAMILIES)[number];

export const ALIGNMENTS = ["left", "center", "right"] as const;
export type Align = (typeof ALIGNMENTS)[number];

export const DATE_FORMATS = [
  "MM/DD/YYYY",
  "DD/MM/YYYY",
  "YYYY-MM-DD",
  "MMMM D, YYYY",
  "D MMMM YYYY",
  "MMDDYYYY",
] as const;

/** Positions are millimeters from the paper's top-left corner, never pixels. */
export interface TemplateField {
  id: string;
  key: string;
  label: string;
  dataType: DataType;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  fontFamily: FontFamily;
  bold: boolean;
  fontSizePt: number;
  letterSpacingPt: number;
  align: Align;
  /** Distance from the bottom edge of the box up to the text baseline. */
  baselineOffsetMm: number;
  multiline: boolean;
  autoShrink: boolean;
  maxChars: number | null;
  dateFormat: string;
}

export interface Template {
  id: string;
  name: string;
  paperName: string;
  paperWidthMm: number;
  paperHeightMm: number;
  /** File name inside the app's backgrounds folder. */
  backgroundFile: string | null;
}

export interface TemplateSummary extends Template {
  fieldCount: number;
  updatedAt: string;
}

export interface PrinterProfile {
  id: string;
  name: string;
  systemPrinter: string | null;
  offsetXMm: number;
  offsetYMm: number;
  scaleXPct: number;
  scaleYPct: number;
}

export interface SavedProfile {
  id: string;
  name: string;
  data: Record<string, string>;
  notes: string;
}

/** Field id → text to print. Checkboxes hold "true" or "". */
export type FieldValues = Record<string, string>;

export type OutputMode = "digital" | "overlay";

export function newField(partial: Partial<TemplateField> = {}): TemplateField {
  return {
    id: newId(),
    key: "field",
    label: "New field",
    dataType: "text",
    xMm: 20,
    yMm: 20,
    widthMm: 50,
    heightMm: 7,
    fontFamily: "sans",
    bold: false,
    fontSizePt: 10,
    letterSpacingPt: 0,
    align: "left",
    baselineOffsetMm: 1.5,
    multiline: false,
    autoShrink: true,
    maxChars: null,
    dateFormat: "MM/DD/YYYY",
    ...partial,
  };
}
