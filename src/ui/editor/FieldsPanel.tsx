import { useState } from "react";
import { askForJson } from "../../ai/provider";
import { DETECTION_SCHEMA, detectionPrompt, parseDetection } from "../../ai/detection";
import { DATE_FORMATS, type Align, type DataType, type FontFamily, type TemplateField } from "../../core/types";
import { roundMm } from "../../core/units";
import { formatDate, slugify } from "../../core/values";
import { FONT_LABELS } from "../../platform/fonts";
import { toBase64 } from "../../platform/files";
import { canvasToJpeg, shrinkImage } from "../../platform/raster";
import { attempt, requireAi, useApp } from "../app-store";
import { Check, LengthInput, NumberInput, Select, TextInput } from "../controls";
import { useEditor } from "../editor-store";

const TYPE_LABELS: Record<DataType, string> = {
  text: "Text",
  date: "Date",
  currency: "Amount",
  tin_id: "TIN or ID number",
  checkbox: "Checkbox",
  signature: "Signature (never printed)",
};

/** Shared area as a fraction of the smaller box. */
function overlap(a: TemplateField, b: TemplateField) {
  const w = Math.min(a.xMm + a.widthMm, b.xMm + b.widthMm) - Math.max(a.xMm, b.xMm);
  const h = Math.min(a.yMm + a.heightMm, b.yMm + b.heightMm) - Math.max(a.yMm, b.yMm);
  return w > 0 && h > 0 ? (w * h) / Math.min(a.widthMm * a.heightMm, b.widthMm * b.heightMm) : 0;
}

export function FieldsPanel({ drawing, onDraw }: { drawing: boolean; onDraw: () => void }) {
  const { fields, selectedId, background, select } = useEditor();
  const [detecting, setDetecting] = useState(false);
  const selected = fields.find((f) => f.id === selectedId);

  const detect = async () => {
    const { template } = useEditor.getState();
    if (!background || !template) return;
    setDetecting(true);
    await attempt(async () => {
      const config = await requireAi();
      const paper = { widthMm: template.paperWidthMm, heightMm: template.paperHeightMm };
      const image = await canvasToJpeg(shrinkImage(background.image), 0.85);
      const json = await askForJson(config, {
        name: "form_fields",
        schema: DETECTION_SCHEMA,
        parts: [
          { kind: "text", text: detectionPrompt(paper) },
          { kind: "file", name: "form.jpg", mimeType: "image/jpeg", base64: toBase64(image) },
        ],
      });
      const editor = useEditor.getState();
      // The user may have opened another form while waiting.
      if (editor.template?.id !== template.id) return;
      const found = parseDetection(json, paper).filter(
        (f) => !editor.fields.some((existing) => overlap(existing, f) > 0.5),
      );
      if (found.length) editor.edit([...editor.fields, ...found]);
      useApp.getState().notify(
        found.length
          ? `Added ${found.length} ${found.length === 1 ? "field" : "fields"}. Check each box against the form before you print.`
          : "No new fields were found on this form.",
      );
    });
    setDetecting(false);
  };

  return (
    <div className="grid gap-4">
      <div className="grid gap-2">
        <button className="btn btn-main" disabled={!background || detecting} onClick={() => void detect()}>
          {detecting ? "Reading the form…" : "Find fields with AI"}
        </button>
        <button className="btn" aria-pressed={drawing} onClick={onDraw}>
          {drawing ? "Drag a box on the form, or press Esc" : "Draw a field"}
        </button>
      </div>
      {selected ? (
        <Inspector key={selected.id} field={selected} />
      ) : (
        <p className="text-muted">
          {fields.length ? "Select a field to change its position and text." : "Mark each place where text goes. AI can find them all at once, or you can draw them."}
        </p>
      )}
      {fields.length > 0 && (
        <section>
          <h2 className="mb-1 font-semibold">All fields ({fields.length})</h2>
          <ul className="-mx-2">
            {fields.map((f) => (
              <li key={f.id}>
                <button aria-current={f.id === selectedId} onClick={() => select(f.id)}
                  className="flex w-full justify-between gap-3 rounded px-2 py-1 text-left hover:bg-guide-pale aria-[current=true]:bg-guide-pale aria-[current=true]:font-semibold">
                  <span className="truncate">{f.label}</span>
                  <span className="shrink-0 text-muted">{TYPE_LABELS[f.dataType].split(" (")[0]}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Inspector({ field }: { field: TemplateField }) {
  const { patch, duplicate, removeSelected } = useEditor();
  const unit = useApp((s) => s.settings.unit);
  const change = (value: Partial<TemplateField>, tag?: string) => patch(field.id, value, tag);
  const hasText = field.dataType !== "checkbox" && field.dataType !== "signature";
  return (
    <section className="grid gap-3 border-y border-line py-4" aria-label={`${field.label} settings`}>
      <TextInput label="Label" value={field.label}
        onChange={(label) => {
          // The column name follows the label until it is set by hand.
          const follows = field.key === slugify(field.label);
          change({ label, ...(follows ? { key: slugify(label) } : {}) }, "label");
        }} />
      <TextInput label="Column name, for CSV files and saved details" value={field.key} onChange={(key) => change({ key }, "key")} />
      <Select label="Type" value={field.dataType} options={Object.entries(TYPE_LABELS) as [DataType, string][]}
        onChange={(dataType) => change({ dataType, ...(dataType === "currency" ? { align: "right" as const } : {}) })} />
      <div className="grid grid-cols-2 gap-2">
        <LengthInput label="X" unit={unit} valueMm={field.xMm} onChange={(xMm) => change({ xMm })} />
        <LengthInput label="Y" unit={unit} valueMm={field.yMm} onChange={(yMm) => change({ yMm })} />
        <LengthInput label="W" unit={unit} valueMm={field.widthMm} min={1} onChange={(widthMm) => change({ widthMm })} />
        <LengthInput label="H" unit={unit} valueMm={field.heightMm} min={1} onChange={(heightMm) => change({ heightMm })} />
      </div>
      {hasText && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <NumberInput label="Font size" suffix="pt" value={field.fontSizePt} min={3} max={144} step={0.5} onChange={(fontSizePt) => change({ fontSizePt })} />
            <NumberInput label="Letter spacing" suffix="pt" value={field.letterSpacingPt} min={-2} max={60} step={0.5} onChange={(letterSpacingPt) => change({ letterSpacingPt })} />
            {!field.multiline && (
              <LengthInput label="Baseline up" unit={unit} valueMm={field.baselineOffsetMm} min={0}
                onChange={(v) => change({ baselineOffsetMm: roundMm(Math.min(v, field.heightMm)) })} />
            )}
            <NumberInput label="Max letters, 0 for any" value={field.maxChars ?? 0} min={0} decimals={0} onChange={(n) => change({ maxChars: Math.round(n) || null })} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Select label="Font" value={field.fontFamily} options={Object.entries(FONT_LABELS) as [FontFamily, string][]} onChange={(fontFamily) => change({ fontFamily })} />
            <Select label="Align" value={field.align} options={[["left", "Left"], ["center", "Center"], ["right", "Right"]] as [Align, string][]} onChange={(align) => change({ align })} />
          </div>
          {field.dataType === "date" && (
            <Select label="Date format" value={field.dateFormat}
              options={DATE_FORMATS.map((f) => [f as string, formatDate("2026-03-09", f)] as const)}
              onChange={(dateFormat) => change({ dateFormat })} />
          )}
          <div>
            <Check label="Bold" checked={field.bold} onChange={(bold) => change({ bold })} />
            <Check label="Shrink long text to fit" checked={field.autoShrink} onChange={(autoShrink) => change({ autoShrink })} />
            {field.dataType === "text" && <Check label="Several lines" checked={field.multiline} onChange={(multiline) => change({ multiline })} />}
          </div>
        </>
      )}
      <p className="text-xs leading-4 text-muted">Arrow keys move the field 0.5 mm. Hold Shift for 0.1 mm.</p>
      <div className="flex gap-2">
        <button className="btn" onClick={duplicate}>Duplicate</button>
        <button className="btn btn-danger" onClick={removeSelected}>Delete</button>
      </div>
    </section>
  );
}
