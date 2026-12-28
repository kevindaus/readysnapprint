import { newId } from "../../core/id";
import { useState } from "react";
import { AUTOFILL_SCHEMA, autofillPrompt, parseAutofill } from "../../ai/autofill";
import { askForJson, type Part } from "../../ai/provider";
import { isChecked } from "../../core/text-layout";
import type { TemplateField } from "../../core/types";
import { formatValue, matchValues } from "../../core/values";
import { pickReference, toBase64, type PickedFile } from "../../platform/files";
import { db } from "../../platform/db";
import { attempt, requireAi, useApp } from "../app-store";
import { Check, Labeled, Select } from "../controls";
import { useEditor } from "../editor-store";

export function FillPanel() {
  const { template, fields, values, setValue, clearValues, select } = useEditor();
  const { savedProfiles, refreshSavedProfiles, notify } = useApp();
  const [text, setText] = useState("");
  const [file, setFile] = useState<PickedFile | null>(null);
  const [profileId, setProfileId] = useState("");
  const [filling, setFilling] = useState(false);
  const profile = savedProfiles.find((p) => p.id === profileId);
  const fillable = fields.filter((f) => f.dataType !== "signature");

  const chooseProfile = (id: string) => {
    setProfileId(id);
    const chosen = savedProfiles.find((p) => p.id === id);
    if (!chosen) return;
    // Names that match need no AI, so they fill right away.
    const matched = matchValues(fillable, chosen.data);
    useEditor.getState().mergeValues(matched);
    const count = Object.keys(matched).length;
    notify(`${count} of ${fillable.length} fields filled from ${chosen.name}.`);
  };

  const autofill = async () => {
    if (!template) return;
    setFilling(true);
    await attempt(async () => {
      const config = await requireAi();
      const parts: Part[] = [{ kind: "text", text: autofillPrompt(fields, new Date().toLocaleDateString("en-CA")) }];
      if (text.trim()) parts.push({ kind: "text", text: `Source text:\n${text}` });
      if (profile) {
        const details = JSON.stringify({ name: profile.name, ...profile.data, notes: profile.notes });
        parts.push({ kind: "text", text: `Saved details:\n${details}` });
      }
      if (file?.mimeType.startsWith("text/")) {
        parts.push({ kind: "text", text: `Source file ${file.name}:\n${new TextDecoder().decode(file.bytes)}` });
      } else if (file) {
        parts.push({ kind: "file", name: file.name, mimeType: file.mimeType, base64: toBase64(file.bytes) });
      }
      const json = await askForJson(config, { name: "form_values", schema: AUTOFILL_SCHEMA, parts });
      const editor = useEditor.getState();
      if (editor.template?.id !== template.id) return;
      const found = parseAutofill(json, fields);
      editor.mergeValues(found);
      notify(`${Object.keys(found).length} of ${fillable.length} fields filled. Check them before you print.`);
    });
    setFilling(false);
  };

  const saveDetails = () =>
    attempt(async () => {
      const data = Object.fromEntries(
        fillable.filter((f) => values[f.id]?.trim()).map((f) => [f.key, values[f.id]!]),
      );
      const name = Object.values(data)[0]?.slice(0, 60) ?? "New details";
      await db.saveSavedProfile({ id: newId(), name, data, notes: "" });
      await refreshSavedProfiles();
      notify(`Saved as “${name}”. Rename it under Saved details.`);
    });

  if (!fillable.length) return <p className="text-muted">This form has no fields yet. Add them in the Fields tab first.</p>;
  const hasSource = !!text.trim() || !!file || !!profile;
  const hasValues = Object.values(values).some((v) => v.trim());

  return (
    <div className="grid gap-5">
      <section className="grid gap-3 border-b border-line pb-5">
        <h2 className="font-semibold">Fill automatically</h2>
        {savedProfiles.length > 0 && (
          <Select label="Saved details" value={profileId} onChange={chooseProfile}
            options={[["", "None"], ...savedProfiles.map((p) => [p.id, p.name] as const)]} />
        )}
        <Labeled label="Paste anything that has the details">
          {(id) => (
            <textarea id={id} className="input" rows={4} value={text} onChange={(e) => setText(e.target.value)}
              placeholder="An email, a chat message, an invoice…" />
          )}
        </Labeled>
        <div className="flex items-center gap-2">
          <button className="btn shrink-0" onClick={() => void attempt(pickReference).then((f) => f && setFile(f))}>Add a file</button>
          {file && (
            <>
              <span className="min-w-0 truncate">{file.name}</span>
              <button className="shrink-0 underline" onClick={() => setFile(null)}>Remove</button>
            </>
          )}
        </div>
        <button className="btn btn-main" disabled={!hasSource || filling} onClick={() => void autofill()}>
          {filling ? "Reading the details…" : "Fill with AI"}
        </button>
      </section>
      <section className="grid gap-3">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Fields</h2>
          <button className="btn btn-quiet px-2" disabled={!hasValues} onClick={clearValues}>Clear all</button>
        </div>
        {fillable.map((f) => <ValueInput key={f.id} field={f} value={values[f.id] ?? ""} onChange={(v) => setValue(f.id, v)} onFocus={() => select(f.id)} />)}
        <button className="btn justify-self-start" disabled={!hasValues} onClick={() => void saveDetails()}>Save these details</button>
      </section>
    </div>
  );
}

function ValueInput({ field, value, onChange, onFocus }: {
  field: TemplateField; value: string; onChange: (value: string) => void; onFocus: () => void;
}) {
  if (field.dataType === "checkbox") {
    return <Check label={field.label} checked={isChecked(value)} onChange={(v) => onChange(v ? "true" : "")} />;
  }
  const shared = {
    className: "input",
    value,
    onFocus,
    spellCheck: false,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
    onBlur: () => {
      const formatted = formatValue(field, value);
      if (formatted !== value) onChange(formatted);
    },
    ...(field.maxChars ? { maxLength: field.maxChars } : {}),
  };
  return (
    <Labeled label={field.label}>
      {(id) => (field.multiline ? <textarea id={id} rows={3} {...shared} /> : <input id={id} autoComplete="off" {...shared} />)}
    </Labeled>
  );
}
