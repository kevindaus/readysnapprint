import Papa from "papaparse";
import type { FieldValues, TemplateField } from "./types";
import { formatValue, normalizeKey } from "./values";

export interface CsvData {
  headers: string[];
  rows: Record<string, string>[];
}

export function parseCsv(text: string): CsvData {
  const result = Papa.parse<Record<string, string>>(text.replace(/^\uFEFF/, ""), {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (h) => h.trim(),
  });
  const headers = (result.meta.fields ?? []).filter(Boolean);
  if (!headers.length || !result.data.length) {
    throw new Error("This CSV has no data rows. It needs a header row and at least one row below it.");
  }
  // A row with missing or extra cells would put values in the wrong boxes.
  const broken = result.errors.find((e) => e.type === "FieldMismatch" || e.type === "Quotes");
  if (broken) {
    const where = broken.row === undefined ? "" : ` in data row ${broken.row + 1}`;
    throw new Error(`The CSV is damaged${where}: ${broken.message}.`);
  }
  return { headers, rows: result.data };
}

/** Field id → CSV column. */
export type ColumnMapping = Record<string, string>;

export function guessMapping(fields: TemplateField[], headers: string[]): ColumnMapping {
  const byKey = new Map(headers.map((h) => [normalizeKey(h), h]));
  const mapping: ColumnMapping = {};
  for (const field of fields) {
    const header = byKey.get(normalizeKey(field.key)) ?? byKey.get(normalizeKey(field.label));
    if (header) mapping[field.id] = header;
  }
  return mapping;
}

/** Unmapped fields take the value typed in the Fill panel, the same on every page. */
export function csvToRecords(
  fields: TemplateField[],
  rows: CsvData["rows"],
  mapping: ColumnMapping,
  shared: FieldValues = {},
): FieldValues[] {
  return rows.map((row) => {
    const record: FieldValues = {};
    for (const field of fields) {
      const column = mapping[field.id];
      record[field.id] = column ? formatValue(field, row[column] ?? "") : (shared[field.id] ?? "");
    }
    return record;
  });
}

/** Makes a safe, unique file name for one record of a batch. */
export function batchFileName(index: number, total: number, label: string): string {
  const number = String(index + 1).padStart(String(total).length, "0");
  const safe = label
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[. ]+|[. ]+$/g, "")
    .slice(0, 80);
  return safe ? `${number} ${safe}.pdf` : `${number}.pdf`;
}
