/** Physical units. The app stores millimeters; everything else is derived. */

export const MM_PER_INCH = 25.4;
export const PT_PER_INCH = 72;
/** 2.834645… — the exact value behind the commonly quoted 2.83465. */
export const PT_PER_MM = PT_PER_INCH / MM_PER_INCH;

export const mmToPt = (mm: number) => mm * PT_PER_MM;
export const ptToMm = (pt: number) => pt / PT_PER_MM;
export const inToMm = (inches: number) => inches * MM_PER_INCH;
export const mmToIn = (mm: number) => mm / MM_PER_INCH;
export const mmToPx = (mm: number, dpi: number) => (mm / MM_PER_INCH) * dpi;

export type Unit = "mm" | "in";

export const fromMm = (mm: number, unit: Unit) => (unit === "mm" ? mm : mmToIn(mm));
export const toMm = (value: number, unit: Unit) => (unit === "mm" ? value : inToMm(value));

/** Hides floating-point dust (0.30000000000000004) without losing print precision. */
export const roundMm = (mm: number) => Math.round(mm * 1000) / 1000;

export interface Paper {
  name: string;
  widthMm: number;
  heightMm: number;
}

export const PAPER_PRESETS: readonly Paper[] = [
  { name: "A4", widthMm: 210, heightMm: 297 },
  { name: "Letter", widthMm: 215.9, heightMm: 279.4 },
  { name: "Legal", widthMm: 215.9, heightMm: 355.6 },
  { name: "Folio / Long", widthMm: 215.9, heightMm: 330.2 },
  { name: "A5", widthMm: 148, heightMm: 210 },
  { name: "Check / Voucher", widthMm: 203.2, heightMm: 76.2 },
];

export const CUSTOM_PAPER = "Custom";

/** Finds the preset a measured page size belongs to, within half a millimeter. */
export function matchPaper(widthMm: number, heightMm: number): Paper {
  const preset = PAPER_PRESETS.find(
    (p) => Math.abs(p.widthMm - widthMm) < 0.5 && Math.abs(p.heightMm - heightMm) < 0.5,
  );
  return preset ?? { name: CUSTOM_PAPER, widthMm: roundMm(widthMm), heightMm: roundMm(heightMm) };
}
