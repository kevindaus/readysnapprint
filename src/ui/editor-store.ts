import { newId } from "../core/id";
import { create } from "zustand";
import type { FieldValues, Template, TemplateField } from "../core/types";
import { roundMm } from "../core/units";
import { db } from "../platform/db";
import { deleteBackground, readBackground } from "../platform/files";
import { loadHtmlImage } from "../platform/raster";
import { messageOf, useApp } from "./app-store";

const HISTORY_LIMIT = 100;
const SAVE_DELAY_MS = 600;

export interface Background {
  bytes: Uint8Array;
  image: HTMLImageElement;
}

interface EditorState {
  template: Template | null;
  fields: TemplateField[];
  values: FieldValues;
  selectedId: string | null;
  background: Background | null;
  past: TemplateField[][];
  future: TemplateField[][];
  /** Consecutive edits with the same tag share one undo step. */
  editTag: string | null;
  saveState: "saved" | "saving" | "failed";

  open(id: string): Promise<void>;
  /** Writes any change that is still waiting to be saved. */
  flush(): Promise<void>;
  close(): Promise<void>;
  rename(name: string): void;
  select(id: string | null): void;
  edit(fields: TemplateField[], tag?: string): void;
  patch(id: string, change: Partial<TemplateField>, tag?: string): void;
  nudge(dxMm: number, dyMm: number): void;
  duplicate(): void;
  removeSelected(): void;
  undo(): void;
  redo(): void;
  setValue(id: string, value: string): void;
  mergeValues(values: FieldValues): void;
  clearValues(): void;
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
let saving: Promise<void> = Promise.resolve();

export const useEditor = create<EditorState>()((set, get) => {
  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    const { template, fields } = get();
    if (!template) return saving;
    // Saves run one after another, so an older one can never land last.
    saving = saving
      .then(() => db.saveTemplate(template, fields))
      .then(() => {
        if (!saveTimer) set({ saveState: "saved" });
      })
      .catch((error: unknown) => {
        set({ saveState: "failed" });
        useApp.getState().notify(`Your changes were not saved: ${messageOf(error)}`, "error");
      });
    return saving;
  };
  const scheduleSave = () => {
    set({ saveState: "saving" });
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, SAVE_DELAY_MS);
  };

  return {
    template: null,
    fields: [],
    values: {},
    selectedId: null,
    background: null,
    past: [],
    future: [],
    editTag: null,
    saveState: "saved",

    async open(id) {
      const loaded = await db.loadTemplate(id);
      if (!loaded) throw new Error("This form no longer exists.");
      let background: Background | null = null;
      if (loaded.template.backgroundFile) {
        try {
          const bytes = await readBackground(loaded.template.backgroundFile);
          background = { bytes, image: await loadHtmlImage(bytes) };
        } catch {
          useApp.getState().notify("The scanned image of this form is missing. Its fields still work.", "error");
        }
      }
      set({
        ...loaded, background, values: {}, selectedId: null, past: [], future: [], editTag: null, saveState: "saved",
      });
    },

    async flush() {
      await (saveTimer ? save() : saving);
    },

    async close() {
      await get().flush();
      set({ template: null, fields: [], values: {}, background: null, selectedId: null });
    },

    rename(name) {
      const { template } = get();
      if (!template) return;
      set({ template: { ...template, name } });
      scheduleSave();
    },

    select: (selectedId) => set({ selectedId, editTag: null }),

    edit(fields, tag) {
      const state = get();
      const continues = tag !== undefined && tag === state.editTag;
      set({
        fields,
        past: continues ? state.past : [...state.past, state.fields].slice(-HISTORY_LIMIT),
        future: [],
        editTag: tag ?? null,
      });
      scheduleSave();
    },

    patch(id, change, tag) {
      get().edit(get().fields.map((f) => (f.id === id ? { ...f, ...change } : f)), tag && `${tag}:${id}`);
    },

    nudge(dxMm, dyMm) {
      const field = get().fields.find((f) => f.id === get().selectedId);
      if (!field) return;
      get().patch(field.id, { xMm: roundMm(field.xMm + dxMm), yMm: roundMm(field.yMm + dyMm) }, "nudge");
    },

    duplicate() {
      const { fields, selectedId } = get();
      const index = fields.findIndex((f) => f.id === selectedId);
      const field = fields[index];
      if (!field) return;
      const copy = { ...field, id: newId(), yMm: roundMm(field.yMm + field.heightMm + 1) };
      get().edit([...fields.slice(0, index + 1), copy, ...fields.slice(index + 1)]);
      set({ selectedId: copy.id });
    },

    removeSelected() {
      const { fields, selectedId } = get();
      if (!selectedId) return;
      get().edit(fields.filter((f) => f.id !== selectedId));
      set({ selectedId: null });
    },

    undo() {
      const { past, fields, future } = get();
      const previous = past.at(-1);
      if (!previous) return;
      set({ fields: previous, past: past.slice(0, -1), future: [fields, ...future], editTag: null });
      scheduleSave();
    },

    redo() {
      const { past, fields, future } = get();
      const next = future[0];
      if (!next) return;
      set({ fields: next, past: [...past, fields], future: future.slice(1), editTag: null });
      scheduleSave();
    },

    setValue: (id, value) => set({ values: { ...get().values, [id]: value } }),
    mergeValues: (values) => set({ values: { ...get().values, ...values } }),
    clearValues: () => set({ values: {} }),
  };
});

export async function deleteTemplate(template: Template) {
  await db.deleteTemplate(template.id);
  // The form is already gone; a leftover image is only wasted space.
  if (template.backgroundFile) await deleteBackground(template.backgroundFile).catch(() => undefined);
}
