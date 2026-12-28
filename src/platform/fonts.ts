import type { FontLoader } from "../core/pdf-engine";
import type { Measure } from "../core/text-layout";
import type { FontFamily } from "../core/types";

const FILES: Record<FontFamily, string> = { sans: "Sans", serif: "Serif", mono: "Mono" };

export const FONT_LABELS: Record<FontFamily, string> = {
  sans: "Sans (Arial widths)",
  serif: "Serif (Times widths)",
  mono: "Mono (Courier widths)",
};

const cssName = (family: FontFamily) => `Form ${FILES[family]}`;
const fontUrl = (family: FontFamily, bold: boolean) =>
  `/fonts/Liberation${FILES[family]}-${bold ? "Bold" : "Regular"}.ttf`;

/** A canvas `font` string for the same file that is embedded in the PDF. */
export const canvasFont = (family: FontFamily, bold: boolean, size: number) =>
  `${bold ? "bold " : ""}${size}px "${cssName(family)}"`;

const files = new Map<string, Promise<Uint8Array>>();

export const loadFont: FontLoader = (family, bold) => {
  const url = fontUrl(family, bold);
  let file = files.get(url);
  if (!file) {
    file = fetch(url).then(async (r) => {
      if (!r.ok) throw new Error(`Could not load the font ${url}.`);
      return new Uint8Array(await r.arrayBuffer());
    });
    files.set(url, file);
    file.catch(() => files.delete(url));
  }
  return file;
};

/** Must finish before the first canvas draw, or text is measured in a fallback font. */
export async function loadCanvasFonts(): Promise<void> {
  await Promise.all(
    (Object.keys(FILES) as FontFamily[]).flatMap((family) =>
      [false, true].map(async (bold) => {
        const face = new FontFace(cssName(family), `url(${fontUrl(family, bold)})`, {
          weight: bold ? "700" : "400",
        });
        document.fonts.add(await face.load());
      }),
    ),
  );
}

const MEASURE_SIZE = 1000;
let context: CanvasRenderingContext2D | null = null;
const widths = new Map<string, number>();

/** Width of one character at 1pt. Measuring singly leaves out kerning, as the PDF does. */
export function charWidth(char: string, family: FontFamily, bold: boolean): number {
  const key = `${family}${bold ? "b" : ""}${char}`;
  let width = widths.get(key);
  if (width === undefined) {
    context ??= document.createElement("canvas").getContext("2d")!;
    context.font = canvasFont(family, bold, MEASURE_SIZE);
    width = context.measureText(char).width / MEASURE_SIZE;
    widths.set(key, width);
  }
  return width;
}

export const canvasMeasure =
  (family: FontFamily, bold: boolean): Measure =>
  (text) =>
    [...text].reduce((sum, char) => sum + charWidth(char, family, bold), 0);
