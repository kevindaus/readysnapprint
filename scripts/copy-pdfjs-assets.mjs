// pdf.js loads these at run time: decoders for scanned PDFs, CJK character maps
// and the standard fonts. They are copied so the app works offline.
import { cpSync, rmSync } from "node:fs";

rmSync("public/pdfjs", { recursive: true, force: true });
for (const folder of ["cmaps", "standard_fonts", "wasm", "iccs"]) {
  cpSync(`node_modules/pdfjs-dist/${folder}`, `public/pdfjs/${folder}`, { recursive: true });
}
