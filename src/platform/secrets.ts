import { invoke } from "@tauri-apps/api/core";
import type { ProviderId } from "../ai/provider";

const secretName = (provider: ProviderId) => `${provider}_api_key`;

/** Keys that the system keychain refused. They last until the app closes. */
const sessionKeys = new Map<ProviderId, string>();

export async function getApiKey(provider: ProviderId): Promise<string | null> {
  const session = sessionKeys.get(provider);
  if (session) return session;
  return invoke<string | null>("get_secret", { name: secretName(provider) }).catch(() => null);
}

/** Says whether the key was stored permanently or only for this session. */
export async function setApiKey(provider: ProviderId, value: string): Promise<"saved" | "session"> {
  try {
    await invoke("set_secret", { name: secretName(provider), value });
    sessionKeys.delete(provider);
    return "saved";
  } catch {
    // Never fall back to a plain file: an unprotected key is worse than retyping it.
    sessionKeys.set(provider, value);
    return "session";
  }
}

export async function deleteApiKey(provider: ProviderId): Promise<void> {
  sessionKeys.delete(provider);
  await invoke("delete_secret", { name: secretName(provider) });
}
