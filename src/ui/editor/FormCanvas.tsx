import type Konva from "konva";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Group, Image as KonvaImage, Layer, Rect, Shape, Stage, Transformer } from "react-konva";
import { newField, type TemplateField } from "../../core/types";
import { roundMm } from "../../core/units";
import { makeMipmaps, pickMipmap } from "../../platform/raster";
import { useApp } from "../app-store";
import { useEditor } from "../editor-store";
import { useSize } from "../use-size";
import { COLORS, RULER_PX, drawGrid, drawGuides, drawInk, drawRuler, fieldLayout } from "./draw";

/** CSS pixels per millimeter at which the paper appears at its true size. */
export const ACTUAL_SIZE = 96 / 25.4;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 40;
const MIN_FIELD_MM = 1.5;

interface Viewport {
  zoom: number;
  x: number;
  y: number;
}

interface Props {
  backgroundOpacity: number;
  showGuides: boolean;
  drawing: boolean;
  onDrawn: () => void;
  zoomRequest: { kind: "fit" | "actual" | "in" | "out"; id: number };
  onZoom: (zoom: number) => void;
}

export function FormCanvas({ backgroundOpacity, showGuides, drawing, onDrawn, zoomRequest, onZoom }: Props) {
  const { template, fields, values, selectedId, background, select, patch, edit } = useEditor();
  const { unit, showGrid } = useApp((s) => s.settings);
  const holder = useRef<HTMLDivElement>(null);
  const size = useSize(holder);
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const [draft, setDraft] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const transformer = useRef<Konva.Transformer>(null);
  const rects = useRef(new Map<string, Konva.Rect>());
  const pan = useRef<{ x: number; y: number } | null>(null);
  const [spaceHeld, setSpaceHeld] = useState(false);

  const mipmaps = useMemo(() => (background ? makeMipmaps(background.image) : []), [background]);

  const width = template?.paperWidthMm ?? 210;
  const height = template?.paperHeightMm ?? 297;
  const selected = fields.find((f) => f.id === selectedId) ?? null;

  const centred = useCallback(
    (zoom: number): Viewport => ({
      zoom,
      x: Math.max(RULER_PX + 16, RULER_PX + (size.width - RULER_PX - width * zoom) / 2),
      y: Math.max(RULER_PX + 16, RULER_PX + (size.height - RULER_PX - height * zoom) / 2),
    }),
    [size, width, height],
  );
  const zoomAround = (current: Viewport, factor: number, px: number, py: number): Viewport => {
    const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, current.zoom * factor));
    const ratio = zoom / current.zoom;
    return { zoom, x: px - (px - current.x) * ratio, y: py - (py - current.y) * ratio };
  };

  const lastRequest = useRef(-1);
  useEffect(() => {
    if (!size.width || (viewport && lastRequest.current === zoomRequest.id)) return;
    lastRequest.current = zoomRequest.id;
    const fit = Math.min((size.width - RULER_PX - 32) / width, (size.height - RULER_PX - 32) / height);
    setViewport((current) => {
      if (!current || zoomRequest.kind === "fit") return centred(fit);
      if (zoomRequest.kind === "actual") return centred(ACTUAL_SIZE);
      return zoomAround(current, zoomRequest.kind === "in" ? 1.25 : 0.8, size.width / 2, size.height / 2);
    });
  }, [zoomRequest, size, viewport, width, height, centred]);

  useEffect(() => {
    if (viewport) onZoom(viewport.zoom);
  }, [viewport, onZoom]);

  useEffect(() => {
    const node = selectedId ? rects.current.get(selectedId) : undefined;
    transformer.current?.nodes(node ? [node] : []);
  }, [selectedId, fields.length, viewport === null]);

  useEffect(() => {
    const track = (e: KeyboardEvent) => {
      if (e.code !== "Space" || isTyping(e.target)) return;
      e.preventDefault();
      setSpaceHeld(e.type === "keydown");
    };
    window.addEventListener("keydown", track);
    window.addEventListener("keyup", track);
    return () => {
      window.removeEventListener("keydown", track);
      window.removeEventListener("keyup", track);
    };
  }, []);

  if (!template) return null;

  const paperPoint = (stage: Konva.Stage | null) => {
    const p = stage?.getPointerPosition();
    return p && viewport ? { x: (p.x - viewport.x) / viewport.zoom, y: (p.y - viewport.y) / viewport.zoom } : null;
  };

  const onMouseDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const stage = e.target.getStage();
    if (e.evt.button === 1 || spaceHeld) {
      pan.current = { x: e.evt.clientX, y: e.evt.clientY };
      return;
    }
    if (drawing) {
      const p = paperPoint(stage);
      if (p) setDraft({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
    } else if (e.target === stage) {
      select(null);
    }
  };
  const onMouseMove = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (pan.current) {
      const dx = e.evt.clientX - pan.current.x;
      const dy = e.evt.clientY - pan.current.y;
      pan.current = { x: e.evt.clientX, y: e.evt.clientY };
      setViewport((v) => v && { ...v, x: v.x + dx, y: v.y + dy });
    } else if (draft) {
      const p = paperPoint(e.target.getStage());
      if (p) setDraft({ ...draft, x1: p.x, y1: p.y });
    }
  };
  const onMouseUp = () => {
    pan.current = null;
    if (!draft) return;
    const w = Math.abs(draft.x1 - draft.x0);
    const h = Math.abs(draft.y1 - draft.y0);
    // A plain click places a field of the usual size.
    const clicked = w < MIN_FIELD_MM || h < MIN_FIELD_MM;
    const heightMm = clicked ? 7 : h;
    const field = newField({
      label: `Field ${fields.length + 1}`,
      key: `field_${fields.length + 1}`,
      xMm: roundMm(Math.min(draft.x0, draft.x1)),
      yMm: roundMm(Math.min(draft.y0, draft.y1)),
      widthMm: roundMm(clicked ? 50 : w),
      heightMm: roundMm(heightMm),
      baselineOffsetMm: roundMm(Math.min(1.5, heightMm / 4)),
    });
    edit([...fields, field]);
    select(field.id);
    setDraft(null);
    onDrawn();
  };
  const onWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const p = e.target.getStage()?.getPointerPosition();
    if (!p) return;
    // Trackpad pinches arrive as wheel events with Ctrl set.
    if (e.evt.ctrlKey || e.evt.metaKey) {
      const factor = Math.exp(-Math.max(-50, Math.min(50, e.evt.deltaY)) * 0.006);
      setViewport((v) => v && zoomAround(v, factor, p.x, p.y));
    } else {
      const { deltaX, deltaY, shiftKey } = e.evt;
      const dx = shiftKey && !deltaX ? deltaY : deltaX;
      const dy = shiftKey && !deltaX ? 0 : deltaY;
      setViewport((v) => v && { ...v, x: v.x - dx, y: v.y - dy });
    }
  };

  const moveField = (field: TemplateField, node: Konva.Node) =>
    patch(field.id, { xMm: roundMm(node.x()), yMm: roundMm(node.y()) }, "drag");

  /** Konva resizes by scaling, so the scale is folded back into a real size. */
  const resizeField = (field: TemplateField, node: Konva.Node) => {
    const widthMm = roundMm(Math.max(MIN_FIELD_MM, node.width() * node.scaleX()));
    const heightMm = roundMm(Math.max(MIN_FIELD_MM, node.height() * node.scaleY()));
    node.scale({ x: 1, y: 1 });
    patch(
      field.id,
      {
        xMm: roundMm(node.x()), yMm: roundMm(node.y()), widthMm, heightMm,
        baselineOffsetMm: Math.min(field.baselineOffsetMm, heightMm),
      },
      "resize",
    );
  };

  const cursor = spaceHeld ? "grab" : drawing ? "crosshair" : "default";
  return (
    <div ref={holder} className="absolute inset-0 bg-desk" style={{ cursor }} data-testid="form-canvas">
      {viewport && size.width > 0 && (
        <Stage width={size.width} height={size.height} onMouseDown={onMouseDown} onMouseMove={onMouseMove}
          onMouseUp={onMouseUp} onMouseLeave={onMouseUp} onWheel={onWheel}>
          <Layer>
            <Group x={viewport.x} y={viewport.y} scaleX={viewport.zoom} scaleY={viewport.zoom}>
              <Rect width={width} height={height} fill="white" shadowColor="#1b2b34" shadowBlur={10}
                shadowOpacity={0.25} shadowOffsetY={2} listening={false} />
              {background && backgroundOpacity > 0 && (
                <KonvaImage image={pickMipmap(mipmaps, background.image.width, width * viewport.zoom)} width={width} height={height} opacity={backgroundOpacity} listening={false} />
              )}
              {showGrid && showGuides && (
                <Shape listening={false} sceneFunc={(c) => drawGrid(c, width, height, viewport.zoom)} />
              )}
              {fields.map((field) => {
                const value = values[field.id] ?? "";
                const isSelected = field.id === selectedId;
                const overflows =
                  !!value && field.dataType !== "checkbox" && field.dataType !== "signature" &&
                  fieldLayout(field, value).overflows;
                return (
                  <Group key={field.id} listening={!drawing && !spaceHeld}>
                    <Rect
                      ref={(node) => {
                        if (node) rects.current.set(field.id, node);
                        else rects.current.delete(field.id);
                      }}
                      x={field.xMm} y={field.yMm} width={field.widthMm} height={field.heightMm}
                      fill={showGuides ? (overflows ? COLORS.alarmPale : COLORS.guidePale) : "rgba(0,0,0,0)"}
                      stroke={overflows ? COLORS.alarm : COLORS.guideDeep}
                      strokeWidth={isSelected ? 2 : 1}
                      strokeScaleEnabled={false}
                      strokeEnabled={showGuides || isSelected}
                      draggable
                      onMouseDown={(e) => {
                        if (e.evt.button === 0) select(field.id);
                      }}
                      onDragMove={(e) => moveField(field, e.target)}
                      onDragEnd={() => useEditor.setState({ editTag: null })}
                      onTransform={(e) => resizeField(field, e.target)}
                      onTransformEnd={() => useEditor.setState({ editTag: null })}
                    />
                    {showGuides && (
                      <Shape listening={false} sceneFunc={(c) => drawGuides(c, field, value, viewport.zoom)} />
                    )}
                    <Shape listening={false} sceneFunc={(c) => drawInk(c, field, value)} />
                  </Group>
                );
              })}
              {draft && (
                <Rect x={Math.min(draft.x0, draft.x1)} y={Math.min(draft.y0, draft.y1)}
                  width={Math.abs(draft.x1 - draft.x0)} height={Math.abs(draft.y1 - draft.y0)}
                  stroke={COLORS.guideDeep} strokeWidth={1.5} strokeScaleEnabled={false} fill={COLORS.guidePale} listening={false} />
              )}
            </Group>
            <Transformer
              ref={transformer} rotateEnabled={false} flipEnabled={false} keepRatio={false} ignoreStroke
              anchorSize={7} anchorStroke={COLORS.guideDeep} borderStroke={COLORS.guideDeep} borderStrokeWidth={1}
              boundBoxFunc={(before, after) =>
                after.width < MIN_FIELD_MM * viewport.zoom || after.height < MIN_FIELD_MM * viewport.zoom ? before : after
              }
            />
          </Layer>
          <Layer listening={false}>
            <Shape sceneFunc={(c) =>
              drawRuler(c, "x", {
                lengthPx: size.width, origin: viewport.x, zoom: viewport.zoom, unit, paperMm: width,
                highlight: selected && [selected.xMm, selected.xMm + selected.widthMm],
              })} />
            <Shape sceneFunc={(c) =>
              drawRuler(c, "y", {
                lengthPx: size.height, origin: viewport.y, zoom: viewport.zoom, unit, paperMm: height,
                highlight: selected && [selected.yMm, selected.yMm + selected.heightMm],
              })} />
            <Rect width={RULER_PX} height={RULER_PX} fill={COLORS.ruler} />
          </Layer>
        </Stage>
      )}
      <span className="pointer-events-none absolute top-0 left-0 grid size-6 place-items-center text-[10px] text-muted">{unit}</span>
    </div>
  );
}

export const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLInputElement
    ? !["checkbox", "range", "radio"].includes(target.type)
    : target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;
