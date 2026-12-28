import { newId } from "../core/id";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useMemo, useRef, useState } from "react";
import { Circle, Image as KonvaImage, Layer, Line, Stage } from "react-konva";
import { isConvex, rectQuad, type Quad } from "../core/homography";
import { CUSTOM_PAPER, PAPER_PRESETS, matchPaper, type Paper } from "../core/units";
import { db } from "../platform/db";
import { pickForm, saveBackground } from "../platform/files";
import { canvasToJpeg, decodeImage, flattenToPaper, makeMipmaps, openPdf, pickMipmap, renderPdfPage } from "../platform/raster";
import { attempt, useApp } from "./app-store";
import { LengthInput, NumberInput, Select, TextInput } from "./controls";
import { useEditor } from "./editor-store";
import { useSize } from "./use-size";

interface Source {
  canvas: HTMLCanvasElement;
  pdf: PDFDocumentProxy | null;
}

const CORNER_NAMES = ["Top left", "Top right", "Bottom right", "Bottom left"];
const PADDING = 32;

export function ImportView() {
  const { go, settings, set } = useApp();
  const unit = settings.unit;
  const [paper, setPaper] = useState<Paper>(PAPER_PRESETS[0]!);
  const [name, setName] = useState("");
  const [source, setSource] = useState<Source | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [corners, setCorners] = useState<Quad | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (message: string, task: () => Promise<void>) => {
    setBusy(message);
    await attempt(task);
    setBusy(null);
  };

  const showPdfPage = async (pdf: PDFDocumentProxy, page: number) => {
    const { canvas, widthMm, heightMm } = await renderPdfPage(pdf, page);
    setSource({ canvas, pdf });
    setPageNumber(page);
    setCorners(rectQuad(canvas.width, canvas.height));
    // A PDF knows its own size, which beats asking for it.
    setPaper(matchPaper(widthMm, heightMm));
  };

  const choose = async () => {
    const file = await attempt(pickForm);
    if (!file) return;
    await run("Opening the form…", async () => {
      if (file.mimeType === "application/pdf") {
        await showPdfPage(await openPdf(file.bytes), 1);
      } else {
        const canvas = await decodeImage(file.bytes, file.mimeType);
        setSource({ canvas, pdf: null });
        setCorners(rectQuad(canvas.width, canvas.height));
      }
      setName((current) => current || file.name.replace(/\.[^.]+$/, ""));
    });
  };

  const create = () =>
    run("Flattening the form…", async () => {
      // Lets the message paint before the page is busy with pixels.
      await new Promise((done) => setTimeout(done, 30));
      let backgroundFile: string | null = null;
      if (source && corners) {
        const flat = flattenToPaper(source.canvas, corners, paper);
        backgroundFile = await saveBackground(await canvasToJpeg(flat));
      }
      const id = newId();
      await db.saveTemplate(
        {
          id, name: name.trim() || "Untitled form", paperName: paper.name,
          paperWidthMm: paper.widthMm, paperHeightMm: paper.heightMm, backgroundFile,
        },
        [],
      );
      await useEditor.getState().open(id);
      go("editor");
    });

  const usable = !corners || isConvex(corners);

  return (
    <div className="flex h-full">
      <aside className="flex w-80 shrink-0 flex-col gap-5 overflow-y-auto border-r border-line p-5">
        <h1 className="text-xl font-semibold">Add a form</h1>
        <TextInput label="Name" value={name} onChange={setName} placeholder="Check voucher" />
        <div className="grid gap-3">
          <Select
            label="Paper size"
            value={paper.name}
            options={[
              ...PAPER_PRESETS.map((p) => [p.name, `${p.name} (${p.widthMm} × ${p.heightMm} mm)`] as const),
              [CUSTOM_PAPER, "Custom size"] as const,
            ]}
            onChange={(value) => setPaper(PAPER_PRESETS.find((p) => p.name === value) ?? { ...paper, name: CUSTOM_PAPER })}
          />
          <div className="grid grid-cols-3 gap-2">
            <LengthInput label="Width" unit={unit} valueMm={paper.widthMm} min={10}
              onChange={(widthMm) => setPaper({ ...matchPaper(widthMm, paper.heightMm), widthMm })} />
            <LengthInput label="Height" unit={unit} valueMm={paper.heightMm} min={10}
              onChange={(heightMm) => setPaper({ ...matchPaper(paper.widthMm, heightMm), heightMm })} />
            <Select label="Unit" value={unit} options={[["mm", "mm"], ["in", "in"]]} onChange={(u) => set("unit", u)} />
          </div>
          <button className="btn justify-self-start"
            onClick={() => setPaper({ ...matchPaper(paper.heightMm, paper.widthMm), widthMm: paper.heightMm, heightMm: paper.widthMm })}>
            Swap width and height
          </button>
        </div>
        {source?.pdf && source.pdf.numPages > 1 && (
          <NumberInput label={`Page (1 to ${source.pdf.numPages})`} value={pageNumber} min={1} max={source.pdf.numPages} decimals={0}
            onChange={(n) => void run("Opening the page…", () => showPdfPage(source.pdf!, Math.round(n)))} />
        )}
        {source && corners && (
          <div className="grid gap-2">
            <p className="text-muted">
              Drag the four handles onto the paper's corners. The area inside becomes exactly {paper.widthMm} × {paper.heightMm} mm.
            </p>
            {!usable && <p className="text-alarm">The corners cross each other. Put each one on its own corner of the paper.</p>}
            <button className="btn justify-self-start" onClick={() => setCorners(rectQuad(source.canvas.width, source.canvas.height))}>
              Use the whole image
            </button>
          </div>
        )}
        <div className="mt-auto grid gap-2">
          {source && <button className="btn" disabled={!!busy} onClick={() => void choose()}>Choose another file</button>}
          <button className={`btn ${source ? "btn-main" : ""}`} disabled={!!busy || !usable} onClick={() => void create()}>
            {source ? "Flatten and continue" : "Continue without an image"}
          </button>
          <button className="btn btn-quiet" onClick={() => go("forms")}>Cancel</button>
        </div>
      </aside>
      <section className="relative min-w-0 flex-1 bg-desk">
        {source && corners ? (
          <CornerEditor canvas={source.canvas} corners={corners} valid={usable} onChange={setCorners} />
        ) : (
          <div className="grid h-full place-content-center justify-items-center gap-3">
            <button className="btn btn-main h-10 px-5 text-sm" disabled={!!busy} onClick={() => void choose()}>
              Choose a PDF, JPG or PNG
            </button>
            <p className="text-muted">For a photo, make sure all four corners of the paper are visible.</p>
          </div>
        )}
        {busy && <p role="status" className="absolute inset-0 grid place-items-center bg-desk/80 text-base font-medium">{busy}</p>}
      </section>
    </div>
  );
}

function CornerEditor({ canvas, corners, valid, onChange }: {
  canvas: HTMLCanvasElement; corners: Quad; valid: boolean; onChange: (corners: Quad) => void;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const size = useSize(holder);
  const [active, setActive] = useState<number | null>(null);
  const mipmaps = useMemo(() => makeMipmaps(canvas), [canvas]);
  const scale = Math.min((size.width - PADDING * 2) / canvas.width, (size.height - PADDING * 2) / canvas.height);
  const left = (size.width - canvas.width * scale) / 2;
  const top = (size.height - canvas.height * scale) / 2;
  const color = valid ? "#0b6a8e" : "#b8125e";
  const points = useMemo(
    () => corners.flatMap((c) => [left + c.x * scale, top + c.y * scale]),
    [corners, left, top, scale],
  );

  const move = (index: number, x: number, y: number) => {
    const next = [...corners] as Quad;
    next[index] = {
      x: Math.min(canvas.width, Math.max(0, x)),
      y: Math.min(canvas.height, Math.max(0, y)),
    };
    onChange(next);
  };

  // Arrow keys move the last-touched corner by one image pixel, or ten with Shift.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (active === null || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      const step = e.shiftKey ? 10 : 1;
      const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (!delta) return;
      e.preventDefault();
      move(active, corners[active]!.x + delta[0]!, corners[active]!.y + delta[1]!);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div ref={holder} className="absolute inset-0">
      {size.width > 0 && (
        <Stage width={size.width} height={size.height}>
          <Layer>
            <KonvaImage image={pickMipmap(mipmaps, canvas.width, canvas.width * scale)} x={left} y={top} width={canvas.width * scale} height={canvas.height * scale} listening={false} />
            <Line points={points} closed stroke={color} strokeWidth={1.5} fill="rgba(124,199,226,0.18)" listening={false} />
            {corners.map((corner, i) => (
              <Circle
                key={CORNER_NAMES[i]}
                name={`corner-${i}`}
                x={left + corner.x * scale}
                y={top + corner.y * scale}
                radius={active === i ? 11 : 9}
                hitStrokeWidth={16}
                stroke={color}
                strokeWidth={2}
                fill="rgba(255,255,255,0.35)"
                draggable
                onMouseDown={() => setActive(i)}
                onDragMove={(e) => {
                  move(i, (e.target.x() - left) / scale, (e.target.y() - top) / scale);
                }}
                onDragEnd={(e) => {
                  // Snaps the handle back if it was dropped outside the image.
                  e.target.position({ x: left + corners[i]!.x * scale, y: top + corners[i]!.y * scale });
                }}
              />
            ))}
          </Layer>
        </Stage>
      )}
      {active !== null && (
        <Loupe canvas={canvas} point={corners[active]!} name={CORNER_NAMES[active]!} right={corners[active]!.x < canvas.width / 2} />
      )}
    </div>
  );
}

/** A magnified view, because a fingertip-sized handle hides the corner under it. */
function Loupe({ canvas, point, name, right }: { canvas: HTMLCanvasElement; point: { x: number; y: number }; name: string; right: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = ref.current?.getContext("2d");
    if (!context) return;
    const span = Math.max(canvas.width, canvas.height) / 25;
    context.fillStyle = "#cfd8dc";
    context.fillRect(0, 0, 160, 160);
    context.drawImage(canvas, point.x - span / 2, point.y - span / 2, span, span, 0, 0, 160, 160);
    context.strokeStyle = "#0b6a8e";
    context.beginPath();
    context.moveTo(80, 0); context.lineTo(80, 160);
    context.moveTo(0, 80); context.lineTo(160, 80);
    context.stroke();
  }, [canvas, point]);
  return (
    <figure className={`pointer-events-none absolute top-4 border border-guide-deep bg-sheet ${right ? "right-4" : "left-4"}`}>
      <canvas ref={ref} width={160} height={160} />
      <figcaption className="px-2 py-1">{name} corner</figcaption>
    </figure>
  );
}

