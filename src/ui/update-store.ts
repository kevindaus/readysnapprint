import type { Update } from "@tauri-apps/plugin-updater";
import { create } from "zustand";
import { checkForUpdate, installUpdate } from "../platform/updater";
import { messageOf } from "./app-store";
import { useEditor } from "./editor-store";

/** How often an open app looks for a new release. */
export const CHECK_INTERVAL_MS = 30 * 60_000;

interface UpdateState {
  step: "idle" | "checking" | "current" | "installing";
  /** A newer release, once one is found. */
  update: Update | null;
  /** The user chose "Later". The notice returns at the next start or newer release. */
  postponed: string | null;
  /** 0 to 1, or null while the size is unknown. */
  progress: number | null;
  error: string | null;
  check(): Promise<void>;
  checkQuietly(): Promise<void>;
  postpone(): void;
  install(): Promise<void>;
}

export const useUpdates = create<UpdateState>()((set, get) => ({
  step: "idle",
  update: null,
  postponed: null,
  progress: null,
  error: null,

  /** The "Check for updates" button: always says what happened. */
  async check() {
    if (get().step === "checking" || get().step === "installing") return;
    set({ step: "checking", error: null });
    try {
      const update = await checkForUpdate();
      set({ step: update ? "idle" : "current", update });
    } catch (error) {
      set({ step: "idle", error: `Could not check for updates: ${messageOf(error)}` });
    }
  },

  /** The background check. Being offline is normal, so failures stay silent. */
  async checkQuietly() {
    if (get().step === "checking" || get().step === "installing") return;
    const update = await checkForUpdate().catch(() => null);
    // The user may have started an installation in the meantime.
    if (update && get().step !== "installing" && update.version !== get().update?.version) set({ update, step: "idle" });
  },

  postpone: () => set({ postponed: get().update?.version ?? null }),

  async install() {
    const { update, step } = get();
    if (!update || step === "installing") return;
    set({ step: "installing", progress: null, error: null });
    try {
      // The app closes during installation, on Windows without any further warning.
      await useEditor.getState().flush();
      await installUpdate(update, (progress) => set({ progress }));
    } catch (error) {
      set({ step: "idle", error: `The update was not installed: ${messageOf(error)}` });
    }
  },
}));

/** Checks now, then regularly, and when the user returns after a long break. */
export function watchForUpdates(): () => void {
  let last = 0;
  const look = () => {
    last = Date.now();
    void useUpdates.getState().checkQuietly();
  };
  // Timers pause while a computer sleeps, so coming back to the window also counts.
  const onFocus = () => {
    if (Date.now() - last >= CHECK_INTERVAL_MS) look();
  };
  look();
  const timer = setInterval(look, CHECK_INTERVAL_MS);
  window.addEventListener("focus", onFocus);
  return () => {
    clearInterval(timer);
    window.removeEventListener("focus", onFocus);
  };
}
