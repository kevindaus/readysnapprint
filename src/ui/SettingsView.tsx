import { getVersion } from "@tauri-apps/api/app";
import type { Update } from "@tauri-apps/plugin-updater";
import { useCallback, useEffect, useState } from "react";
import { PROVIDERS, testConnection, type ProviderId } from "../ai/provider";
import { deleteApiKey, getApiKey, setApiKey } from "../platform/secrets";
import { checkForUpdate, installUpdate } from "../platform/updater";
import { attempt, messageOf, modelFor, useApp } from "./app-store";
import { Page, Select, TextInput } from "./controls";

export function SettingsView() {
  return (
    <Page title="Settings">
      <div className="grid max-w-xl gap-9">
        <AiSettings />
        <UnitSettings />
        <UpdateSettings />
      </div>
    </Page>
  );
}

function AiSettings() {
  const { settings, set, notify } = useApp();
  const { provider } = settings;
  const info = PROVIDERS[provider];
  const [hasKey, setHasKey] = useState(false);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const modelKey = provider === "gemini" ? "geminiModel" : "openaiModel";

  const refresh = useCallback(async () => setHasKey(!!(await getApiKey(provider))), [provider]);
  useEffect(() => {
    setKey("");
    void refresh();
  }, [refresh]);

  const save = () =>
    attempt(async () => {
      const result = await setApiKey(provider, key.trim());
      setKey("");
      await refresh();
      notify(
        result === "saved"
          ? "API key saved in your computer's keychain."
          : "Your computer's keychain is not available, so the key is kept only until you close the app.",
      );
    });
  const test = async () => {
    setBusy(true);
    await attempt(async () => {
      const apiKey = await getApiKey(provider);
      if (!apiKey) throw new Error("Save an API key first.");
      await testConnection({ provider, apiKey, model: modelFor(settings, provider) });
      notify(`${info.name} is ready to use.`);
    });
    setBusy(false);
  };

  return (
    <section className="grid gap-3">
      <h2 className="text-base font-semibold">AI service</h2>
      <p className="text-muted">
        Finding fields and filling with AI send the form image and the details you provide to this service. Everything else stays on this computer.
      </p>
      <Select label="Service" value={provider} onChange={(p) => set("provider", p)}
        options={(Object.keys(PROVIDERS) as ProviderId[]).map((id) => [id, PROVIDERS[id].name] as const)} />
      <div className="grid grid-cols-[1fr_auto] items-end gap-2">
        <TextInput label="API key" type="password" value={key} onChange={setKey}
          placeholder={hasKey ? "Saved. Type a new key to replace it" : `Get one at ${info.keyUrl}`} />
        <button className="btn btn-main" disabled={!key.trim()} onClick={() => void save()}>Save key</button>
      </div>
      <TextInput label="Model" value={settings[modelKey]} onChange={(m) => set(modelKey, m)}
        onBlur={() => settings[modelKey].trim() || set(modelKey, info.defaultModel)} />
      <div className="flex gap-2">
        <button className="btn" disabled={!hasKey || busy} onClick={() => void test()}>{busy ? "Testing…" : "Test connection"}</button>
        {hasKey && (
          <button className="btn btn-danger" onClick={() => void attempt(() => deleteApiKey(provider)).then(refresh)}>Remove key</button>
        )}
      </div>
    </section>
  );
}

function UnitSettings() {
  const { settings, set } = useApp();
  return (
    <section className="grid gap-3">
      <h2 className="text-base font-semibold">Measurements</h2>
      <Select label="Show sizes in" value={settings.unit} onChange={(u) => set("unit", u)} options={[["mm", "Millimeters"], ["in", "Inches"]]} />
    </section>
  );
}

type UpdateState =
  | { step: "idle" | "checking" | "current" }
  | { step: "available"; update: Update }
  | { step: "installing"; progress: number | null }
  | { step: "failed"; message: string };

function UpdateSettings() {
  const [version, setVersion] = useState("");
  const [state, setState] = useState<UpdateState>({ step: "idle" });
  useEffect(() => void getVersion().then(setVersion), []);

  const check = async () => {
    setState({ step: "checking" });
    try {
      const update = await checkForUpdate();
      setState(update ? { step: "available", update } : { step: "current" });
    } catch (error) {
      setState({ step: "failed", message: `Could not check for updates: ${messageOf(error)}` });
    }
  };
  const install = async (update: Update) => {
    setState({ step: "installing", progress: null });
    try {
      await installUpdate(update, (progress) => setState({ step: "installing", progress }));
    } catch (error) {
      setState({ step: "failed", message: `The update was not installed: ${messageOf(error)}` });
    }
  };

  return (
    <section className="grid justify-items-start gap-3">
      <h2 className="text-base font-semibold">Updates</h2>
      <p>You have version {version}.</p>
      {state.step === "available" ? (
        <>
          <p className="max-w-[65ch] whitespace-pre-wrap select-text">Version {state.update.version} is available.{state.update.body ? `\n${state.update.body}` : ""}</p>
          <button className="btn btn-main" onClick={() => void install(state.update)}>Install and restart</button>
        </>
      ) : (
        <button className="btn" disabled={state.step === "checking" || state.step === "installing"} onClick={() => void check()}>
          Check for updates
        </button>
      )}
      <p role="status" className={state.step === "failed" ? "text-alarm select-text" : "text-muted"}>
        {state.step === "checking" && "Checking…"}
        {state.step === "current" && "You have the latest version."}
        {state.step === "installing" && `Downloading${state.progress === null ? "…" : ` ${Math.round(state.progress * 100)}%`}`}
        {state.step === "failed" && state.message}
      </p>
    </section>
  );
}
