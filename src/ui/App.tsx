import { useEffect, useState } from "react";
import { loadCanvasFonts } from "../platform/fonts";
import { checkForUpdate } from "../platform/updater";
import { messageOf, useApp, type View } from "./app-store";
import { EditorView } from "./editor/EditorView";
import { useEditor } from "./editor-store";
import { FormsView } from "./FormsView";
import { ImportView } from "./ImportView";
import { PrintersView } from "./PrintersView";
import { ProfilesView } from "./ProfilesView";
import { SettingsView } from "./SettingsView";

const NAV: [View["name"], string][] = [
  ["forms", "Forms"],
  ["printers", "Printers"],
  ["profiles", "Saved details"],
  ["settings", "Settings"],
];

export function App() {
  const { view, notice, go, dismiss, notify, load } = useApp();
  const [ready, setReady] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([load(), loadCanvasFonts()])
      .then(() => setReady(true))
      .catch((e: unknown) => setFailure(messageOf(e)));
  }, [load]);

  useEffect(() => {
    if (import.meta.env.DEV) return;
    // Being offline at startup is normal, so only good news is shown.
    checkForUpdate()
      .then((update) => update && notify(`Version ${update.version} is available. Install it from Settings.`))
      .catch(() => undefined);
  }, [notify]);

  useEffect(() => {
    if (!notice || notice.tone === "error") return;
    const timer = setTimeout(dismiss, 5000);
    return () => clearTimeout(timer);
  }, [notice, dismiss]);

  if (failure) {
    return (
      <main className="grid h-full place-content-center gap-2 p-10">
        <h1 className="text-lg font-semibold">ReadySnapPrint could not start</h1>
        <p className="max-w-[65ch] select-text">{failure}</p>
      </main>
    );
  }
  if (!ready) return null;

  const active = view.name === "import" || view.name === "editor" ? "forms" : view.name;
  const navigate = async (name: View["name"]) => {
    // An old notice belongs to the screen it appeared on.
    dismiss();
    if (view.name === "editor") await useEditor.getState().close();
    go(name);
  };

  return (
    <div className="flex h-full flex-col">
      <nav className="flex h-11 shrink-0 items-center gap-1 border-b border-line px-4" aria-label="Main">
        <span className="mr-5 font-bold">ReadySnapPrint</span>
        {NAV.map(([name, label]) => (
          <button
            key={name}
            aria-current={active === name ? "page" : undefined}
            onClick={() => void navigate(name)}
            className="h-full border-b-2 border-transparent px-3 text-muted hover:text-text aria-[current]:border-guide-deep aria-[current]:font-semibold aria-[current]:text-text"
          >
            {label}
          </button>
        ))}
      </nav>
      <main className="min-h-0 flex-1">
        {view.name === "forms" && <FormsView />}
        {view.name === "import" && <ImportView />}
        {view.name === "editor" && <EditorView />}
        {view.name === "printers" && <PrintersView />}
        {view.name === "profiles" && <ProfilesView />}
        {view.name === "settings" && <SettingsView />}
      </main>
      {notice && (
        <div
          role={notice.tone === "error" ? "alert" : "status"}
          className={`fixed bottom-5 left-1/2 z-50 flex max-w-xl -translate-x-1/2 items-start gap-4 rounded border px-4 py-2.5 shadow-lg ${
            notice.tone === "error" ? "border-alarm bg-alarm-pale" : "border-guide-deep bg-guide-pale"
          }`}
        >
          <span className="select-text">{notice.text}</span>
          <button className="font-semibold underline" onClick={dismiss}>Dismiss</button>
        </div>
      )}
    </div>
  );
}
