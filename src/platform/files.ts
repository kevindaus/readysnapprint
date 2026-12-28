import { newId } from "../core/id";
import { open, save } from "@tauri-apps/plugin-dialog";
import { BaseDirectory, exists, mkdir, readFile, remove, writeFile } from "@tauri-apps/plugin-fs";

export interface PickedFile {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}

const MIME_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  txt: "text/plain",
  csv: "text/csv",
};

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

async function pick(title: string, name: string, extensions: string[]): Promise<PickedFile | null> {
  const path = await open({ title, multiple: false, filters: [{ name, extensions }] });
  if (!path) return null;
  const extension = path.split(".").pop()?.toLowerCase() ?? "";
  return {
    name: fileName(path),
    mimeType: MIME_TYPES[extension] ?? "application/octet-stream",
    bytes: await readFile(path),
  };
}

export const pickForm = () => pick("Open a form", "PDF or image", ["pdf", "jpg", "jpeg", "png"]);
export const pickReference = () =>
  pick("Open a reference file", "PDF, text or image", ["pdf", "txt", "csv", "jpg", "jpeg", "png", "webp"]);
export const pickCsv = () => pick("Open a CSV file", "CSV", ["csv"]);

const safeName = (name: string) => name.replace(/[\\/:*?"<>|]/g, " ").trim() || "form";

/** Returns the saved file's name, or null when the user cancels. */
export async function savePdfAs(suggestedName: string, bytes: Uint8Array): Promise<string | null> {
  const path = await save({
    title: "Save PDF",
    defaultPath: `${safeName(suggestedName)}.pdf`,
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });
  if (!path) return null;
  await writeFile(path, bytes);
  return fileName(path);
}

export const pickFolder = () => open({ title: "Choose a folder for the PDFs", directory: true, recursive: true });

export async function writeToFolder(folder: string, name: string, bytes: Uint8Array) {
  const separator = folder.includes("\\") ? "\\" : "/";
  const path = `${folder}${separator}${name}`;
  // createNew refuses to replace a file that is already there.
  await writeFile(path, bytes, { createNew: true }).catch(async (error: unknown) => {
    if (await exists(path)) throw new Error(`${name} already exists in that folder. Choose an empty folder.`);
    throw error;
  });
}

const BACKGROUNDS = { baseDir: BaseDirectory.AppData };

export async function saveBackground(bytes: Uint8Array): Promise<string> {
  const name = `${newId()}.jpg`;
  await mkdir("backgrounds", { ...BACKGROUNDS, recursive: true });
  await writeFile(`backgrounds/${name}`, bytes, BACKGROUNDS);
  return name;
}

export const readBackground = (name: string) => readFile(`backgrounds/${name}`, BACKGROUNDS);

export const deleteBackground = (name: string) => remove(`backgrounds/${name}`, BACKGROUNDS);

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}
