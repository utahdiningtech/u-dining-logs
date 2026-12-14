# U Dining Food Safety Logs

Digital replacement for the paper QAF food-safety log forms used across University of Utah Dining (Chartwells).

**Status: prototype.** Sample data only, nothing is persisted — reloading the page resets everything. Not a system of record yet.

## What it is

A single `public/index.html`. No build step, no dependencies, no backend.

Fifteen log forms are defined as data at the top of the script and drawn by one rendering engine. Adding a form means adding a definition, not writing a new screen.

| | |
|---|---|
| Compass QAF forms | QAF-02, 02A, 03, 04, 05, 10, 11, 22, 27, 28, 34, 39 |
| Locally made forms | Cooler/Freezer Temperature Log, Equipment Daily Checklist, Chicken Cooking/Temp Log |

Each definition carries:

- `scope` — `location`, `station`, `asset` (one sheet per cooler or wash station) or `trip`
- `sheet_period` — day / week / month, matching the paper form's header
- `entry_cadence` — every 2 hours, fixed times, daily, weekly, or on an event. Separate from the sheet period, and it's what the dashboard uses to decide "overdue"
- `layout` — `rows`, `slots` (time-slot grid), `cards` (transport), `checklist` (equipment)
- validation rules per field — max, min, exact value, danger band — which flag a reading and force a corrective action before the sheet can be submitted

## Views

**Station tablet** — what an hourly associate sees. Location → key → station, then only that station's logs. The unit's shared logs are the "Unit logs" choice on the station screen. If a submission fails, the entries stay on the device and the associate presses Submit again.

**Dashboard** — what a manager sees after sign-in with an email and a password. The "Sign in" button is at the top right. Without a sign-in, Dashboard and Settings show only a "For managers only" notice. Station logs never need an account. Scoped to the locations that manager is mapped to. Shows what's overdue by cadence, what's out of range, what's missing a corrective action. Open any sheet to read its entries, then verify to lock it read-only. "Export for auditor" renders the sheet back into the Compass paper layout.

**Settings** — admin only. Two checkbox grids set the forms for each location and the locations for each manager. The last row of each grid adds a location or a manager. A click on a name edits it. Delete asks you to type "delete", and you cannot undo it. The records of a deleted location stay in the database. An admin sees every location.

## Known gaps before this is real

- No backend. Nothing is stored.
- Location keys are in the page source. Fine for a demo, not for production.
- No history view — verified sheets have nowhere to go yet.
- QAF-03 hot-holding threshold, the QAF-10 sanitizer band, and whether QAF-04 or the local cooler log is the record of truth all need QA confirmation.
- Digital retention policy undecided. The paper forms say "retain on file for 30 days."

## Deploying

Cloudflare Workers static assets, connected to this repo. `wrangler.jsonc` serves everything in `public/`. Every push to `main` redeploys.
