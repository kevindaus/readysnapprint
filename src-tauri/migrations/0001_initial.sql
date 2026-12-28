-- Every position and size is stored in physical millimeters measured from the
-- top-left corner of the paper. Font sizes are stored in points.

CREATE TABLE templates (
  id                 TEXT PRIMARY KEY NOT NULL,
  name               TEXT NOT NULL,
  paper_name         TEXT NOT NULL,
  paper_width_mm     REAL NOT NULL CHECK (paper_width_mm > 0),
  paper_height_mm    REAL NOT NULL CHECK (paper_height_mm > 0),
  background_file    TEXT,
  created_at         TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE template_fields (
  id                 TEXT PRIMARY KEY NOT NULL,
  template_id        TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
  sort_order         INTEGER NOT NULL DEFAULT 0,
  key                TEXT NOT NULL,
  label              TEXT NOT NULL,
  data_type          TEXT NOT NULL DEFAULT 'text'
                       CHECK (data_type IN ('text','date','currency','tin_id','checkbox','signature')),
  x_mm               REAL NOT NULL,
  y_mm               REAL NOT NULL,
  width_mm           REAL NOT NULL CHECK (width_mm > 0),
  height_mm          REAL NOT NULL CHECK (height_mm > 0),
  font_family        TEXT NOT NULL DEFAULT 'sans' CHECK (font_family IN ('sans','serif','mono')),
  bold               INTEGER NOT NULL DEFAULT 0 CHECK (bold IN (0, 1)),
  font_size_pt       REAL NOT NULL DEFAULT 10 CHECK (font_size_pt > 0),
  letter_spacing_pt  REAL NOT NULL DEFAULT 0,
  align              TEXT NOT NULL DEFAULT 'left' CHECK (align IN ('left','center','right')),
  baseline_offset_mm REAL NOT NULL DEFAULT 1,
  multiline          INTEGER NOT NULL DEFAULT 0 CHECK (multiline IN (0, 1)),
  auto_shrink        INTEGER NOT NULL DEFAULT 1 CHECK (auto_shrink IN (0, 1)),
  max_chars          INTEGER CHECK (max_chars IS NULL OR max_chars > 0),
  date_format        TEXT NOT NULL DEFAULT 'MM/DD/YYYY'
);

CREATE INDEX idx_template_fields_template ON template_fields(template_id, sort_order);

CREATE TABLE printer_profiles (
  id                 TEXT PRIMARY KEY NOT NULL,
  name               TEXT NOT NULL UNIQUE,
  system_printer     TEXT,
  offset_x_mm        REAL NOT NULL DEFAULT 0,
  offset_y_mm        REAL NOT NULL DEFAULT 0,
  scale_x_pct        REAL NOT NULL DEFAULT 100.0 CHECK (scale_x_pct BETWEEN 50 AND 150),
  scale_y_pct        REAL NOT NULL DEFAULT 100.0 CHECK (scale_y_pct BETWEEN 50 AND 150),
  created_at         TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE saved_profiles (
  id                 TEXT PRIMARY KEY NOT NULL,
  name               TEXT NOT NULL,
  data_json          TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(data_json)),
  notes              TEXT NOT NULL DEFAULT '',
  created_at         TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Non-secret preferences only. API keys live in the operating system keychain.
CREATE TABLE settings (
  key                TEXT PRIMARY KEY NOT NULL,
  value              TEXT NOT NULL
);
