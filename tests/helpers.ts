import { readFile } from "node:fs/promises";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { FontLoader } from "../src/core/pdf-engine";
import { ptToMm } from "../src/core/units";

const STYLES = { sans: "Sans", serif: "Serif", mono: "Mono" };

export const loadFont: FontLoader = async (family, bold) =>
  new Uint8Array(
    await readFile(`public/fonts/Liberation${STYLES[family]}-${bold ? "Bold" : "Regular"}.ttf`),
  );

/** Reads a PDF back with an independent parser. Positions are mm from the top-left. */
export async function readPdf(bytes: Uint8Array) {
  const doc = await getDocument({
    data: bytes.slice(),
    standardFontDataUrl: "node_modules/pdfjs-dist/standard_fonts/",
    verbosity: 0,
  }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const [x0, y0, x1, y1] = page.view as [number, number, number, number];
    const { items } = await page.getTextContent();
    const texts = items.flatMap((item) =>
      "str" in item && item.str.trim()
        ? [
            {
              text: item.str,
              xMm: ptToMm(item.transform[4]),
              yMm: ptToMm(y1 - item.transform[5]),
              sizePt: item.transform[3] as number,
              widthMm: ptToMm(item.width),
            },
          ]
        : [],
    );
    pages.push({ view: [x0, y0, x1, y1], texts, operators: await page.getOperatorList() });
  }
  return { doc, pages };
}
