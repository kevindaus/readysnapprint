import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";

/** Returns the newer version, or null when this one is current. */
export const checkForUpdate = () => check({ timeout: 15_000 });

/** Downloads, verifies the signature, installs, then restarts the app. */
export async function installUpdate(update: Update, onProgress: (fraction: number | null) => void) {
  let total = 0;
  let received = 0;
  await update.downloadAndInstall((event) => {
    if (event.event === "Started") total = event.data.contentLength ?? 0;
    if (event.event === "Progress") {
      received += event.data.chunkLength;
      onProgress(total ? received / total : null);
    }
  });
  await relaunch();
}
