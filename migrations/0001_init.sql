CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin','manager')),
  pass_hash TEXT,
  pass_salt TEXT,
  setup_token TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE locations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  unit TEXT,
  tablet_key TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE stations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  location_id TEXT NOT NULL,
  name TEXT NOT NULL
);
CREATE TABLE assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  location_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  label TEXT NOT NULL
);
CREATE TABLE user_locations (
  user_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  PRIMARY KEY (user_id, location_id)
);
CREATE TABLE sheets (
  id TEXT PRIMARY KEY,
  form_code TEXT NOT NULL,
  location_id TEXT NOT NULL,
  station TEXT NOT NULL DEFAULT '',
  asset TEXT NOT NULL DEFAULT '',
  period_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  verified_by TEXT,
  verified_at TEXT,
  UNIQUE(form_code, location_id, station, asset, period_key)
);
CREATE TABLE entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sheet_id TEXT NOT NULL,
  data TEXT NOT NULL,
  initials TEXT,
  flagged INTEGER NOT NULL DEFAULT 0,
  corrective TEXT,
  device TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX idx_sheets_loc ON sheets(location_id, form_code);
CREATE INDEX idx_entries_sheet ON entries(sheet_id, created_at);
INSERT INTO users (id,email,name,role,setup_token) VALUES
 ('u_admin','lakshminarasimha.ravipati@compass-usa.com','Lakshmi Ravipati','admin','REPLACE_WITH_A_RANDOM_TOKEN');
INSERT INTO locations (id,name,unit,tablet_key) VALUES
 ('khv','Kahlert Village','U-4102','1111'),
 ('phc','Peterson Heritage Center','U-4108','2222'),
 ('mil','Miller Cafe','U-4121','3333'),
 ('epi','Cafe Epicenter','U-4133','4444'),
 ('crv','Crimson View','U-4140','5555'),
 ('prc','Price Computing Building','U-4155','6666');
INSERT INTO user_locations (user_id,location_id) VALUES
 ('u_admin','khv'),('u_admin','phc'),('u_admin','mil'),('u_admin','epi'),('u_admin','crv'),('u_admin','prc');
INSERT INTO stations (location_id,name) VALUES
 ('khv','Hot Line 1'),('khv','Hot Line 2'),('khv','Cold Rail'),('khv','Grill'),('khv','Bakery'),('khv','Dish Room'),
 ('phc','Hot Line'),('phc','Salad Bar'),('phc','Grill'),('phc','Dish Room'),
 ('mil','Service Line'),('mil','Dish'),
 ('epi','Hot Line'),('epi','Deli'),('epi','Dish'),
 ('crv','Main Line'),('crv','Dish'),
 ('prc','Grab & Go');
INSERT INTO assets (location_id,kind,label) VALUES
 ('khv','cold_unit','Walk-in Cooler 1'),('khv','cold_unit','Walk-in Cooler 2'),('khv','cold_unit','Reach-in Freezer A'),
 ('khv','cold_unit','Dairy Cooler 1'),('khv','cold_unit','Line Cooler 3'),
 ('khv','wash_station','Prep Station 1'),('khv','wash_station','Prep Station 2'),
 ('phc','cold_unit','Walk-in Cooler 1'),('phc','cold_unit','Salad Bar Rail'),('phc','cold_unit','Freezer 1'),
 ('phc','wash_station','Produce Sink'),
 ('mil','cold_unit','Grab & Go Case'),('mil','cold_unit','Back Reach-in'),('mil','wash_station','Prep Sink'),
 ('epi','cold_unit','Line Cooler'),('epi','cold_unit','Walk-in'),('epi','wash_station','Wash Station A'),
 ('crv','cold_unit','Walk-in Cooler'),('crv','cold_unit','Freezer 2'),('crv','wash_station','Prep 1'),
 ('prc','cold_unit','Grab & Go Case 1');
