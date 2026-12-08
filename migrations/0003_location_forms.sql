-- Which forms a location actually uses. A row here means the form is switched
-- OFF for that location: absence means it is used. Defaulting to "used" keeps
-- a form that should exist from quietly disappearing before anyone has mapped
-- the location, which matters more than tidiness in a safety record.
CREATE TABLE IF NOT EXISTS location_forms_off (
  location_id TEXT NOT NULL,
  form_code   TEXT NOT NULL,
  turned_off_by TEXT,
  turned_off_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (location_id, form_code)
);
