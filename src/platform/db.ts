import Database from "@tauri-apps/plugin-sql";
import type {
  PrinterProfile, SavedProfile, Template, TemplateField, TemplateSummary,
} from "../core/types";

export interface SqlConnection {
  execute(sql: string, params?: unknown[]): Promise<unknown>;
  select<T>(sql: string, params?: unknown[]): Promise<T>;
}

let connection: Promise<SqlConnection> | undefined;
const defaultConnection = () => (connection ??= Database.load("sqlite:readysnapprint.db"));

/** The columns of template_fields and the property each one stores. */
const FIELD_COLUMNS: Record<string, keyof TemplateField> = {
  id: "id",
  key: "key",
  label: "label",
  data_type: "dataType",
  x_mm: "xMm",
  y_mm: "yMm",
  width_mm: "widthMm",
  height_mm: "heightMm",
  font_family: "fontFamily",
  bold: "bold",
  font_size_pt: "fontSizePt",
  letter_spacing_pt: "letterSpacingPt",
  align: "align",
  baseline_offset_mm: "baselineOffsetMm",
  multiline: "multiline",
  auto_shrink: "autoShrink",
  max_chars: "maxChars",
  date_format: "dateFormat",
};
const BOOLEAN_COLUMNS = new Set(["bold", "multiline", "auto_shrink"]);

const TEMPLATE_COLUMNS = `t.id, t.name, t.paper_name AS paperName, t.paper_width_mm AS paperWidthMm,
  t.paper_height_mm AS paperHeightMm, t.background_file AS backgroundFile`;

type Row = Record<string, string | number | null>;

/**
 * The SQL plugin hands each statement to a connection pool, so BEGIN and COMMIT may
 * land on different connections. Writes below are therefore single statements.
 */
export function createStore(connect: () => Promise<SqlConnection>) {
  const execute = async (sql: string, params: unknown[] = []) => {
    await (await connect()).execute(sql, params);
  };
  const select = async <T>(sql: string, params: unknown[] = []) =>
    (await connect()).select<T[]>(sql, params);

  return {
    listTemplates: () =>
      select<TemplateSummary>(
        `SELECT ${TEMPLATE_COLUMNS}, t.updated_at AS updatedAt,
           (SELECT COUNT(*) FROM template_fields f WHERE f.template_id = t.id) AS fieldCount
         FROM templates t ORDER BY t.updated_at DESC, t.name`,
      ),

    async loadTemplate(id: string): Promise<{ template: Template; fields: TemplateField[] } | null> {
      const [template] = await select<Template>(
        `SELECT ${TEMPLATE_COLUMNS} FROM templates t WHERE t.id = $1`, [id],
      );
      if (!template) return null;
      const rows = await select<Row>(
        "SELECT * FROM template_fields WHERE template_id = $1 ORDER BY sort_order", [id],
      );
      const fields = rows.map((row) =>
        Object.fromEntries(
          Object.entries(FIELD_COLUMNS).map(([column, property]) => [
            property,
            BOOLEAN_COLUMNS.has(column) ? row[column] === 1 : row[column],
          ]),
        ) as unknown as TemplateField,
      );
      return { template, fields };
    },

    async saveTemplate(template: Template, fields: TemplateField[]) {
      await execute(
        `INSERT INTO templates (id, name, paper_name, paper_width_mm, paper_height_mm, background_file)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, paper_name = excluded.paper_name,
           paper_width_mm = excluded.paper_width_mm, paper_height_mm = excluded.paper_height_mm,
           background_file = excluded.background_file, updated_at = CURRENT_TIMESTAMP`,
        [template.id, template.name, template.paperName, template.paperWidthMm,
          template.paperHeightMm, template.backgroundFile],
      );
      const columns = Object.keys(FIELD_COLUMNS);
      const rows = fields.map((field) =>
        Object.fromEntries(
          columns.map((c) => {
            const value = field[FIELD_COLUMNS[c]!];
            return [c, typeof value === "boolean" ? Number(value) : value];
          }),
        ),
      );
      const json = JSON.stringify(rows);
      // Adds and updates before removing, so an interruption can never lose a field.
      await execute(
        `INSERT INTO template_fields (template_id, sort_order, ${columns.join(", ")})
         SELECT $1, j.key, ${columns.map((c) => `json_extract(j.value, '$.${c}')`).join(", ")}
         FROM json_each($2) AS j WHERE true
         ON CONFLICT (id) DO UPDATE SET sort_order = excluded.sort_order,
           ${columns.slice(1).map((c) => `${c} = excluded.${c}`).join(", ")}`,
        [template.id, json],
      );
      await execute(
        `DELETE FROM template_fields WHERE template_id = $1
         AND id NOT IN (SELECT json_extract(value, '$.id') FROM json_each($2))`,
        [template.id, json],
      );
    },

    deleteTemplate: (id: string) => execute("DELETE FROM templates WHERE id = $1", [id]),

    listPrinterProfiles: () =>
      select<PrinterProfile>(
        `SELECT id, name, system_printer AS systemPrinter, offset_x_mm AS offsetXMm,
           offset_y_mm AS offsetYMm, scale_x_pct AS scaleXPct, scale_y_pct AS scaleYPct
         FROM printer_profiles ORDER BY name COLLATE NOCASE`,
      ),

    savePrinterProfile: (p: PrinterProfile) =>
      execute(
        `INSERT INTO printer_profiles
           (id, name, system_printer, offset_x_mm, offset_y_mm, scale_x_pct, scale_y_pct)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, system_printer = excluded.system_printer,
           offset_x_mm = excluded.offset_x_mm, offset_y_mm = excluded.offset_y_mm,
           scale_x_pct = excluded.scale_x_pct, scale_y_pct = excluded.scale_y_pct,
           updated_at = CURRENT_TIMESTAMP`,
        [p.id, p.name, p.systemPrinter, p.offsetXMm, p.offsetYMm, p.scaleXPct, p.scaleYPct],
      ),

    deletePrinterProfile: (id: string) => execute("DELETE FROM printer_profiles WHERE id = $1", [id]),

    async listSavedProfiles(): Promise<SavedProfile[]> {
      const rows = await select<{ id: string; name: string; dataJson: string; notes: string }>(
        "SELECT id, name, data_json AS dataJson, notes FROM saved_profiles ORDER BY name COLLATE NOCASE",
      );
      return rows.map(({ dataJson, ...row }) => ({
        ...row,
        data: JSON.parse(dataJson) as Record<string, string>,
      }));
    },

    saveSavedProfile: (p: SavedProfile) =>
      execute(
        `INSERT INTO saved_profiles (id, name, data_json, notes) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, data_json = excluded.data_json,
           notes = excluded.notes, updated_at = CURRENT_TIMESTAMP`,
        [p.id, p.name, JSON.stringify(p.data), p.notes],
      ),

    deleteSavedProfile: (id: string) => execute("DELETE FROM saved_profiles WHERE id = $1", [id]),

    async loadSettings(): Promise<Record<string, string>> {
      const rows = await select<{ key: string; value: string }>("SELECT key, value FROM settings");
      return Object.fromEntries(rows.map((r) => [r.key, r.value]));
    },

    saveSetting: (key: string, value: string) =>
      execute(
        `INSERT INTO settings (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        [key, value],
      ),
  };
}

export const db = createStore(defaultConnection);
