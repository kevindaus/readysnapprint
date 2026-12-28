import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { DatabaseSync } from "node:sqlite";
import { beforeEach, expect, it, vi } from "vitest";
import { createStore } from "../src/platform/db";
import { newField, type Template } from "../src/core/types";

vi.mock("@tauri-apps/plugin-sql", () => ({ default: {} }));

// Runs the shipped migration on a real SQLite database.
const sqlite = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
let raw: DatabaseSync;
let store: ReturnType<typeof createStore>;

beforeEach(() => {
  raw = new sqlite.DatabaseSync(":memory:");
  raw.exec(readFileSync("src-tauri/migrations/0001_initial.sql", "utf8"));
  const bind = (params: unknown[] = []) =>
    Object.fromEntries(params.map((p, i) => [`$${i + 1}`, p])) as Record<string, string>;
  store = createStore(async () => ({
    execute: async (sql, params) => raw.prepare(sql).run(bind(params)),
    select: async <T>(sql: string, params?: unknown[]) =>
      raw.prepare(sql).all(bind(params)).map((r) => ({ ...r })) as T,
  }));
});

const template: Template = {
  id: "t1", name: "Voucher", paperName: "A4", paperWidthMm: 210, paperHeightMm: 297, backgroundFile: null,
};

it("round-trips a template with its fields in order", async () => {
  const fields = [
    newField({ label: "It's \"quoted\" ñ", bold: true, maxChars: 12, xMm: 12.345 }),
    newField({ label: "B", multiline: true, letterSpacingPt: 1.25 }),
  ];
  await store.saveTemplate(template, fields);
  expect(await store.loadTemplate("t1")).toEqual({ template, fields });
});

it("updates, reorders and removes fields on save", async () => {
  const [a, b, c] = [newField({ label: "a" }), newField({ label: "b" }), newField({ label: "c" })];
  await store.saveTemplate(template, [a, b, c]);
  await store.saveTemplate({ ...template, name: "New" }, [c, { ...a, xMm: 99 }]);
  const loaded = await store.loadTemplate("t1");
  expect(loaded?.template.name).toBe("New");
  expect(loaded?.fields).toEqual([c, { ...a, xMm: 99 }]);
  expect((await store.listTemplates())[0]).toMatchObject({ fieldCount: 2 });
  await store.saveTemplate(template, []);
  expect((await store.loadTemplate("t1"))?.fields).toEqual([]);
});

it("deletes fields together with their template", async () => {
  await store.saveTemplate(template, [newField()]);
  await store.deleteTemplate("t1");
  expect(raw.prepare("SELECT COUNT(*) AS n FROM template_fields").get()).toMatchObject({ n: 0 });
});

it("keeps printer profiles, saved profiles and settings", async () => {
  const printer = { id: "p", name: "Epson L3210 – Tray 1", systemPrinter: null, offsetXMm: -0.4, offsetYMm: 1.1, scaleXPct: 100.2, scaleYPct: 99.8 };
  await store.savePrinterProfile(printer);
  await expect(store.savePrinterProfile({ ...printer, id: "q" })).rejects.toThrow(/UNIQUE/);
  expect(await store.listPrinterProfiles()).toEqual([printer]);
  const person = { id: "s", name: "Ana", data: { tin: "123" }, notes: "n" };
  await store.saveSavedProfile(person);
  expect(await store.listSavedProfiles()).toEqual([person]);
  await store.saveSetting("unit", "mm");
  await store.saveSetting("unit", "in");
  expect(await store.loadSettings()).toEqual({ unit: "in" });
});
