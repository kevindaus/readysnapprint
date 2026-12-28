/** Turns PDFs and photos into canvases, and canvases into JPEG files. */
import type { PDFDocumentProxy } from "pdfjs-dist";
import { rectQuad, warpPerspective, type Quad } from "../core/homography";
import { PT_PER_INCH, mmToPx, ptToMm } from "../core/units";

export const RENDER_DPI = 300;
const MAX_PIXELS = 24_000_000;
const MAX_PHOTO_EDGE = 5000;

const makeCanvas = (width: number, height: number) => {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("This image is too large to open.");
  return { canvas, context };
};

export async function openPdf(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  // The legacy build also runs in the older WebKit versions of macOS and Linux.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const { default: workerUrl } = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const base = new URL("/pdfjs/", location.href).href;
  try {
    return await pdfjs.getDocument({
      // pdf.js takes ownership of the buffer it is given.
      data: bytes.slice(),
      cMapUrl: `${base}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${base}standard_fonts/`,
      wasmUrl: `${base}wasm/`,
      iccUrl: `${base}iccs/`,
    }).promise;
  } catch (error) {
    if ((error as Error).name === "PasswordException") {
      throw new Error("This PDF is password-protected. Save a copy without the password and try again.");
    }
    throw new Error("This PDF could not be opened. It may be damaged.");
  }
}

export async function renderPdfPage(doc: PDFDocumentProxy, pageNumber: number, dpi = RENDER_DPI) {
  const page = await doc.getPage(pageNumber);
  const natural = page.getViewport({ scale: 1 });
  const wanted = dpi / PT_PER_INCH;
  const limit = Math.sqrt(MAX_PIXELS / (natural.width * natural.height));
  const viewport = page.getViewport({ scale: Math.min(wanted, limit) });
  const { canvas } = makeCanvas(viewport.width, viewport.height);
  await page.render({ canvas, viewport, background: "white" }).promise;
  return { canvas, widthMm: ptToMm(natural.width), heightMm: ptToMm(natural.height) };
}

export async function decodeImage(bytes: Uint8Array, mimeType: string): Promise<HTMLCanvasElement> {
  // createImageBitmap applies the rotation that phone cameras store in the file.
  const bitmap = await createImageBitmap(new Blob([bytes.slice()], { type: mimeType })).catch(() => {
    throw new Error("This image could not be opened. Use a JPG or PNG file.");
  });
  const scale = Math.min(1, MAX_PHOTO_EDGE / Math.max(bitmap.width, bitmap.height));
  const { canvas, context } = makeCanvas(bitmap.width * scale, bitmap.height * scale);
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

/** Flattens the area inside `corners` to the paper's exact proportions. */
export function flattenToPaper(
  source: HTMLCanvasElement,
  corners: Quad,
  paper: { widthMm: number; heightMm: number },
): HTMLCanvasElement {
  let width = mmToPx(paper.widthMm, RENDER_DPI);
  let height = mmToPx(paper.heightMm, RENDER_DPI);
  const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (width * height)));
  width = Math.round(width * scale);
  height = Math.round(height * scale);

  const { canvas, context } = makeCanvas(width, height);
  const full = rectQuad(source.width, source.height);
  const untouched = corners.every(
    (c, i) => Math.abs(c.x - full[i]!.x) < 0.5 && Math.abs(c.y - full[i]!.y) < 0.5,
  );
  if (untouched) {
    context.drawImage(source, 0, 0, width, height);
    return canvas;
  }
  const pixels = source.getContext("2d")!.getImageData(0, 0, source.width, source.height);
  const flat = warpPerspective(pixels, corners, width, height);
  context.putImageData(new ImageData(flat.data, width, height), 0, 0);
  return canvas;
}

export async function canvasToJpeg(canvas: HTMLCanvasElement, quality = 0.88): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
  if (!blob) throw new Error("The form image could not be saved.");
  return new Uint8Array(await blob.arrayBuffer());
}

export async function loadHtmlImage(bytes: Uint8Array, mimeType = "image/jpeg"): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(new Blob([bytes.slice()], { type: mimeType }));
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } finally {
    // The decoded image no longer needs its source.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  return image;
}

/** A copy small enough to send to a vision model, but still sharp enough to read. */
export function shrinkImage(image: HTMLImageElement, maxEdge = 2048): HTMLCanvasElement {
  const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
  const { canvas, context } = makeCanvas(image.naturalWidth * scale, image.naturalHeight * scale);
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * Halved copies of an image, largest first. Drawing a 300 dpi scan straight onto a
 * small canvas skips pixels, which makes thin form lines vanish.
 */
export function makeMipmaps(image: HTMLImageElement | HTMLCanvasElement): CanvasImageSource[] {
  const levels: CanvasImageSource[] = [image];
  let current: CanvasImageSource = image;
  let { width, height } = image;
  while (width > 400) {
    width /= 2;
    height /= 2;
    const { canvas, context } = makeCanvas(width, height);
    context.imageSmoothingQuality = "high";
    context.drawImage(current, 0, 0, canvas.width, canvas.height);
    levels.push(canvas);
    current = canvas;
  }
  return levels;
}

/** The smallest level that still has a pixel for every screen pixel. */
export function pickMipmap(levels: CanvasImageSource[], fullWidth: number, shownWidth: number) {
  const pixels = shownWidth * (window.devicePixelRatio || 1);
  const level = Math.max(0, Math.floor(Math.log2(fullWidth / pixels)));
  return levels[Math.min(level, levels.length - 1)]!;
}
