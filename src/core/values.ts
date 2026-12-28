/** Formats raw values the way a field wants them printed. */
import { isChecked } from "./text-layout";
import type { FieldValues, TemplateField } from "./types";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Reformats ISO dates only: 03/04/2026 is ambiguous, so it is left as written. */
export function formatDate(value: string, format: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(value.trim());
  if (!match) return value;
  const [, year, month, day] = match as unknown as [string, string, string, string];
  const name = MONTHS[Number(month) - 1];
  if (!name || Number(day) < 1 || Number(day) > 31) return value;
  return format.replace(/YYYY|MMMM|MM|DD|D/g, (token) => {
    switch (token) {
      case "YYYY": return year;
      case "MMMM": return name;
      case "MM": return month;
      case "DD": return day;
      default: return String(Number(day));
    }
  });
}

/** Adds separators and cents: 1234.5 → 1,234.50. Keeps anything that is not a plain number. */
export function formatCurrency(value: string): string {
  const match = /^(-?)([\d,]+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return value;
  const digits = match[2]!.replace(/,/g, "");
  if (!digits) return value;
  const grouped = digits.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+$)/g, ",");
  return `${match[1]}${grouped}.${(match[3] ?? "").padEnd(2, "0")}`;
}

/** Groups 9 to 14 digit tax numbers: 123456789000 → 123-456-789-000. */
export function formatTin(value: string): string {
  const digits = value.replace(/[\s-]/g, "");
  if (!/^\d{9,14}$/.test(digits)) return value;
  const groups = [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6, 9), digits.slice(9)];
  return groups.filter(Boolean).join("-");
}

export function formatValue(field: TemplateField, value: string): string {
  switch (field.dataType) {
    case "date": return formatDate(value, field.dateFormat);
    case "currency": return formatCurrency(value);
    case "tin_id": return formatTin(value);
    case "checkbox": return isChecked(value) ? "true" : "";
    default: return value;
  }
}

/** "Payee Name", "payee_name" and "PAYEE-NAME" all become "payeename". */
export const normalizeKey = (key: string) => key.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** "Payee's Name (Last)" → "payees_name_last" */
export const slugify = (label: string) =>
  label
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "_")
    .replace(/^_+|_+$/g, "") || "field";

/** Fills every field whose key or label appears in `data`. Needs no AI. */
export function matchValues(fields: TemplateField[], data: Record<string, string>): FieldValues {
  const lookup = new Map(Object.entries(data).map(([k, v]) => [normalizeKey(k), v]));
  const values: FieldValues = {};
  for (const field of fields) {
    const value = lookup.get(normalizeKey(field.key)) ?? lookup.get(normalizeKey(field.label));
    if (value?.trim()) values[field.id] = formatValue(field, value);
  }
  return values;
}
