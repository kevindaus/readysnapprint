import { useCallback, useEffect, useState } from "react";
import type { TemplateSummary } from "../core/types";
import { db } from "../platform/db";
import { attempt, useApp } from "./app-store";
import { DeleteButton, Page } from "./controls";
import { deleteTemplate, useEditor } from "./editor-store";

const editedOn = (sqliteTime: string) =>
  new Date(`${sqliteTime.replace(" ", "T")}Z`).toLocaleDateString(undefined, { dateStyle: "medium" });

export function FormsView() {
  const go = useApp((s) => s.go);
  const [forms, setForms] = useState<TemplateSummary[] | null>(null);
  const refresh = useCallback(async () => {
    setForms((await attempt(db.listTemplates)) ?? []);
  }, []);
  useEffect(() => void refresh(), [refresh]);

  const openForm = (id: string) =>
    attempt(async () => {
      await useEditor.getState().open(id);
      go("editor");
    });

  if (!forms) return null;
  if (!forms.length) {
    return (
      <div className="grid h-full place-content-center bg-desk">
        {/* A blank sheet with printer's crosshairs: the state before anything is on paper. */}
        <div className="relative grid h-[424px] w-[300px] content-center gap-3 bg-sheet px-9 shadow-md">
          {["left-3 top-3", "right-3 top-3", "left-3 bottom-3", "right-3 bottom-3"].map((corner) => (
            <span key={corner} aria-hidden className={`absolute size-4 ${corner}`}>
              <span className="absolute left-1/2 h-full w-px bg-guide" />
              <span className="absolute top-1/2 h-px w-full bg-guide" />
            </span>
          ))}
          <h1 className="text-xl leading-6 font-semibold">Add your first form</h1>
          <p className="text-muted">
            Scan or photograph a blank form. Mark where the text goes once, then fill and print it as often as you like.
          </p>
          <button className="btn btn-main justify-self-start" onClick={() => go("import")}>Add a form</button>
        </div>
      </div>
    );
  }

  return (
    <Page title="Forms" actions={<button className="btn btn-main" onClick={() => go("import")}>Add a form</button>}>
      <ul className="divide-y divide-line border-y border-line">
        {forms.map((form) => (
          <li key={form.id} className="flex items-center gap-5 py-3">
            <PaperIcon width={form.paperWidthMm} height={form.paperHeightMm} />
            <button className="min-w-0 flex-1 text-left" onClick={() => void openForm(form.id)}>
              <span className="block truncate text-[15px] font-semibold hover:underline">{form.name}</span>
              <span className="text-muted">
                {form.paperName}, {form.paperWidthMm} × {form.paperHeightMm} mm, {form.fieldCount}{" "}
                {form.fieldCount === 1 ? "field" : "fields"}, edited {editedOn(form.updatedAt)}
              </span>
            </button>
            <button className="btn" onClick={() => void openForm(form.id)}>Open</button>
            <DeleteButton label="Delete" onDelete={() => void attempt(() => deleteTemplate(form)).then(refresh)} />
          </li>
        ))}
      </ul>
    </Page>
  );
}

/** The sheet's true proportions, so a check and a long form are told apart at a glance. */
function PaperIcon({ width, height }: { width: number; height: number }) {
  const scale = 44 / 356;
  return (
    <span className="grid w-12 shrink-0 place-items-center" aria-hidden>
      <span className="block border border-guide-deep bg-sheet" style={{ width: Math.min(48, width * scale), height: Math.min(48, height * scale) }} />
    </span>
  );
}
