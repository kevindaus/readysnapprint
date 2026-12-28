import { useCallback, useEffect, useState } from "react";
import { useApp } from "../app-store";
import { useEditor } from "../editor-store";
import { BatchPanel } from "./BatchPanel";
import { FieldsPanel } from "./FieldsPanel";
import { FillPanel } from "./FillPanel";
import { ACTUAL_SIZE, FormCanvas, isTyping } from "./FormCanvas";
import { PrintPanel } from "./PrintPanel";

const TABS = [
  ["fields", "Fields"],
  ["fill", "Fill"],
  ["print", "Print"],
  ["batch", "CSV batch"],
] as const;
type Tab = (typeof TABS)[number][0];
type ZoomKind = "fit" | "actual" | "in" | "out";

export function EditorView() {
  const { template, fields, past, future, saveState, rename, undo, redo } = useEditor();
  const { settings, set } = useApp();
  const [tab, setTab] = useState<Tab>(fields.length ? "fill" : "fields");
  const [opacity, setOpacity] = useState(100);
  const [showGuides, setShowGuides] = useState(true);
  const [drawing, setDrawing] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [zoomRequest, setZoomRequest] = useState<{ kind: ZoomKind; id: number }>({ kind: "fit", id: 0 });
  const requestZoom = useCallback((kind: ZoomKind) => setZoomRequest((r) => ({ kind, id: r.id + 1 })), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const editor = useEditor.getState();
      const command = e.ctrlKey || e.metaKey;
      if (isTyping(e.target)) return;
      const key = e.key.toLowerCase();
      if (command && key === "z") (e.shiftKey ? editor.redo : editor.undo)();
      else if (command && key === "y") editor.redo();
      else if (command && key === "d") editor.duplicate();
      else if (command && key === "0") requestZoom("fit");
      else if (command && (key === "=" || key === "+")) requestZoom("in");
      else if (command && key === "-") requestZoom("out");
      else if (key === "delete" || key === "backspace") editor.removeSelected();
      else if (key === "escape") {
        setDrawing(false);
        editor.select(null);
      } else if (key.startsWith("arrow") && editor.selectedId) {
        const step = e.shiftKey ? 0.1 : 0.5;
        const [dx, dy] = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key] ?? [0, 0];
        editor.nudge(dx! * step, dy! * step);
      } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [requestZoom]);

  if (!template) return null;
  return (
    <div className="flex h-full">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-3">
          <input aria-label="Form name" className="input w-44 min-w-24 shrink border-transparent bg-transparent text-sm font-semibold"
            value={template.name} onChange={(e) => rename(e.target.value)} />
          <span role="status" className={`w-16 shrink-0 ${saveState === "failed" ? "text-alarm" : "text-muted"}`}>
            {{ saved: "Saved", saving: "Saving…", failed: "Not saved" }[saveState]}
          </span>
          <button className="btn btn-quiet px-2" disabled={!past.length} onClick={undo}>Undo</button>
          <button className="btn btn-quiet px-2" disabled={!future.length} onClick={redo}>Redo</button>
          <div className="ml-auto flex items-center gap-3">
            <label className="flex items-center gap-2 text-muted">
              Scan
              <input type="range" min={0} max={100} step={5} value={opacity} className="w-24 accent-guide-deep"
                aria-label="Scan visibility" onChange={(e) => setOpacity(Number(e.target.value))} />
              <span className="w-9">{opacity}%</span>
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" className="size-4 accent-guide-deep" checked={settings.showGrid}
                onChange={(e) => set("showGrid", e.target.checked)} />
              Grid
            </label>
            <label className="flex items-center gap-1.5" title="Blue marks never print">
              <input type="checkbox" className="size-4 accent-guide-deep" checked={showGuides}
                onChange={(e) => setShowGuides(e.target.checked)} />
              Guides
            </label>
            <select aria-label="Unit" className="input w-20" value={settings.unit} onChange={(e) => set("unit", e.target.value as "mm" | "in")}>
              <option value="mm">mm</option>
              <option value="in">in</option>
            </select>
            <div className="flex items-center">
              <button className="btn btn-quiet px-2.5" aria-label="Zoom out" onClick={() => requestZoom("out")}>−</button>
              <button className="btn btn-quiet w-14 px-0" title="Show at actual size" onClick={() => requestZoom("actual")}>
                {Math.round((zoom / ACTUAL_SIZE) * 100)}%
              </button>
              <button className="btn btn-quiet px-2.5" aria-label="Zoom in" onClick={() => requestZoom("in")}>+</button>
              <button className="btn btn-quiet px-2" onClick={() => requestZoom("fit")}>Fit</button>
            </div>
          </div>
        </div>
        <div className="relative min-h-0 flex-1">
          <FormCanvas backgroundOpacity={opacity / 100} showGuides={showGuides} drawing={drawing}
            onDrawn={() => setDrawing(false)} zoomRequest={zoomRequest} onZoom={setZoom} />
        </div>
      </div>
      <aside className="flex w-[340px] shrink-0 flex-col border-l border-line">
        <div role="tablist" className="flex h-12 shrink-0 border-b border-line px-2">
          {TABS.map(([key, label]) => (
            <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
              className="flex-1 border-b-2 border-transparent text-muted hover:text-text aria-selected:border-guide-deep aria-selected:font-semibold aria-selected:text-text">
              {label}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4" role="tabpanel">
          {tab === "fields" && <FieldsPanel drawing={drawing} onDraw={() => setDrawing(!drawing)} />}
          {tab === "fill" && <FillPanel />}
          {tab === "print" && <PrintPanel />}
          {tab === "batch" && <BatchPanel />}
        </div>
      </aside>
    </div>
  );
}
