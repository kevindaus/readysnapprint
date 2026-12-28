import { newId } from "../core/id";
import { useState } from "react";
import type { SavedProfile } from "../core/types";
import { db } from "../platform/db";
import { attempt, useApp } from "./app-store";
import { DeleteButton, Labeled, Page, TextInput } from "./controls";

type Draft = Omit<SavedProfile, "data"> & { rows: [string, string][] };

const toDraft = ({ data, ...rest }: SavedProfile): Draft => ({ ...rest, rows: Object.entries(data) });
const blank = (): Draft => ({
  id: newId(), name: "", notes: "", rows: [["name", ""], ["address", ""], ["tin", ""]],
});

export function ProfilesView() {
  const { savedProfiles, refreshSavedProfiles, notify } = useApp();
  const [draft, setDraft] = useState<Draft | null>(() => (savedProfiles[0] ? toDraft(savedProfiles[0]) : null));

  const save = () =>
    attempt(async () => {
      if (!draft) return;
      const name = draft.name.trim();
      if (!name) throw new Error("Give these details a name first.");
      const filled = draft.rows.map(([k, v]) => [k.trim(), v] as const).filter(([k]) => k);
      if (new Set(filled.map(([k]) => k)).size !== filled.length) {
        throw new Error("Two rows have the same field name. Rename one of them.");
      }
      await db.saveSavedProfile({ id: draft.id, name, notes: draft.notes, data: Object.fromEntries(filled) });
      await refreshSavedProfiles();
      notify(`Saved ${name}.`);
    });
  const setRow = (index: number, row: [string, string]) =>
    setDraft((d) => d && { ...d, rows: d.rows.map((r, i) => (i === index ? row : r)) });

  return (
    <Page title="Saved details" intro="People and companies you fill forms for. Pick one in a form's Fill tab to reuse everything here."
      actions={<button className="btn btn-main" onClick={() => setDraft(blank())}>Add details</button>}>
      <div className="grid grid-cols-[14rem_minmax(0,1fr)] gap-10">
        <ul>
          {savedProfiles.map((p) => (
            <li key={p.id}>
              <button aria-current={p.id === draft?.id} onClick={() => setDraft(toDraft(p))}
                className="w-full truncate rounded px-3 py-1.5 text-left hover:bg-guide-pale aria-[current=true]:bg-guide-pale aria-[current=true]:font-semibold">
                {p.name}
              </button>
            </li>
          ))}
          {!savedProfiles.length && <li className="text-muted">Nothing saved yet.</li>}
        </ul>
        {draft && (
          <div className="grid max-w-xl gap-4">
            <TextInput label="Name" value={draft.name} onChange={(name) => setDraft({ ...draft, name })} placeholder="Ana Cruz" />
            <div className="grid gap-2">
              <div className="grid grid-cols-[11rem_1fr_2rem] gap-2 text-muted"><span>Field name</span><span>Value</span></div>
              {draft.rows.map(([key, value], i) => (
                <div key={i} className="grid grid-cols-[11rem_1fr_2rem] gap-2">
                  <input aria-label="Field name" className="input" value={key} onChange={(e) => setRow(i, [e.target.value, value])} />
                  <input aria-label={`Value of ${key || "new field"}`} className="input" value={value} onChange={(e) => setRow(i, [key, e.target.value])} />
                  <button className="btn btn-quiet px-0" aria-label={`Remove ${key || "row"}`}
                    onClick={() => setDraft({ ...draft, rows: draft.rows.filter((_, j) => j !== i) })}>×</button>
                </div>
              ))}
              <button className="btn justify-self-start" onClick={() => setDraft({ ...draft, rows: [...draft.rows, ["", ""]] })}>Add a row</button>
            </div>
            <Labeled label="Notes for AI" hint="Anything that does not fit a row, such as how the name appears on checks.">
              {(id) => <textarea id={id} className="input" rows={4} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />}
            </Labeled>
            <div className="flex gap-2">
              <button className="btn btn-main" onClick={() => void save()}>Save</button>
              {savedProfiles.some((p) => p.id === draft.id) && (
                <DeleteButton label="Delete" onDelete={() => void attempt(async () => {
                  await db.deleteSavedProfile(draft.id);
                  await refreshSavedProfiles();
                  setDraft(null);
                })} />
              )}
            </div>
          </div>
        )}
      </div>
    </Page>
  );
}
