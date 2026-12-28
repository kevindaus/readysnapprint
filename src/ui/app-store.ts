import { create } from "zustand";
import { PROVIDERS, type AiConfig, type ProviderId } from "../ai/provider";
import type { Unit } from "../core/units";
import type { PrinterProfile, SavedProfile } from "../core/types";
import { db } from "../platform/db";
import { getApiKey } from "../platform/secrets";

export type View =
  | { name: "forms" }
  | { name: "import" }
  | { name: "editor" }
  | { name: "printers" }
  | { name: "profiles" }
  | { name: "settings" };

export interface Settings {
  unit: Unit;
  showGrid: boolean;
  provider: ProviderId;
  geminiModel: string;
  openaiModel: string;
  printerProfileId: string;
}

const DEFAULTS: Settings = {
  unit: "mm",
  showGrid: true,
  provider: "gemini",
  geminiModel: PROVIDERS.gemini.defaultModel,
  openaiModel: PROVIDERS.openai.defaultModel,
  printerProfileId: "",
};

export interface Notice {
  id: number;
  tone: "info" | "error";
  text: string;
}

interface AppState {
  view: View;
  settings: Settings;
  printerProfiles: PrinterProfile[];
  savedProfiles: SavedProfile[];
  notice: Notice | null;
  go(view: View["name"]): void;
  notify(text: string, tone?: Notice["tone"]): void;
  dismiss(): void;
  set<K extends keyof Settings>(key: K, value: Settings[K]): void;
  load(): Promise<void>;
  refreshPrinterProfiles(): Promise<void>;
  refreshSavedProfiles(): Promise<void>;
}

export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : typeof error === "string" ? error : "Something went wrong.";

let noticeId = 0;

export const useApp = create<AppState>()((set, get) => ({
  view: { name: "forms" },
  settings: DEFAULTS,
  printerProfiles: [],
  savedProfiles: [],
  notice: null,

  go: (name) => set({ view: { name } }),
  notify: (text, tone = "info") => set({ notice: { id: ++noticeId, tone, text } }),
  dismiss: () => set({ notice: null }),

  set(key, value) {
    set({ settings: { ...get().settings, [key]: value } });
    db.saveSetting(key, JSON.stringify(value)).catch((e: unknown) => get().notify(messageOf(e), "error"));
  },

  async load() {
    const stored = await db.loadSettings();
    const known = Object.entries(stored).filter(([key]) => key in DEFAULTS);
    set({
      settings: {
        ...DEFAULTS,
        ...Object.fromEntries(known.map(([key, value]) => [key, JSON.parse(value) as unknown])),
      },
    });
    await Promise.all([get().refreshPrinterProfiles(), get().refreshSavedProfiles()]);
  },

  refreshPrinterProfiles: async () => set({ printerProfiles: await db.listPrinterProfiles() }),
  refreshSavedProfiles: async () => set({ savedProfiles: await db.listSavedProfiles() }),
}));

export const modelFor = (settings: Settings, provider: ProviderId) =>
  provider === "gemini" ? settings.geminiModel : settings.openaiModel;

/** Runs a task and shows its failure as a notice. Resolves to undefined on failure. */
export async function attempt<T>(task: () => Promise<T>): Promise<T | undefined> {
  try {
    return await task();
  } catch (error) {
    useApp.getState().notify(messageOf(error), "error");
    return undefined;
  }
}

export async function requireAi(): Promise<AiConfig> {
  const { settings } = useApp.getState();
  const apiKey = await getApiKey(settings.provider);
  if (!apiKey) {
    throw new Error(`Add your ${PROVIDERS[settings.provider].name} API key in Settings first.`);
  }
  return { provider: settings.provider, model: modelFor(settings, settings.provider), apiKey };
}
