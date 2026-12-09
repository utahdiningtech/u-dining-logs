// U Dining Food Safety Logs — API worker
// Static files are served from /public by the ASSETS binding; anything under
// /api/ is handled here against D1.

const JSON_H = { "Content-Type": "application/json" };
const ok = (d, extra) => new Response(JSON.stringify(d ?? { ok: true }), { headers: { ...JSON_H, ...(extra || {}) } });
const bad = (msg, code) => new Response(JSON.stringify({ error: msg }), { status: code || 400, headers: JSON_H });

/* ---------- names typed in Settings ---------- */
// These end up in the page's HTML and in the "|"-joined sheet id.
const clean = (v) => String(v ?? "").replace(/[<>"|\\]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
const cleanList = (a) => [...new Set((Array.isArray(a) ? a : []).map(clean).filter(Boolean))].slice(0, 40);
const EMAIL = /^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$/;

/* ---------- password hashing (PBKDF2, Web Crypto) ---------- */
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const randHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));

async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: enc.encode(salt), iterations: 100000, hash: "SHA-256" },
    key,
    256
  );
  return hex(bits);
}
// constant-time-ish compare
function same(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/* ---------- sessions ---------- */
const COOKIE = "udl_session";

function cookieFrom(req) {
  const raw = req.headers.get("Cookie") || "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === COOKIE) return v.join("=");
  }
  return null;
}

async function currentUser(req, env) {
  const token = cookieFrom(req);
  if (!token) return null;
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.role
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token = ?1 AND s.expires_at > datetime('now') AND u.active = 1`
  ).bind(token).first();
  if (!row) return null;
  // An admin sees every location in use, so a new one needs no extra step.
  const locs = row.role === "admin"
    ? await env.DB.prepare(`SELECT id AS location_id FROM locations WHERE active = 1`).all()
    : await env.DB.prepare(
        `SELECT ul.location_id FROM user_locations ul JOIN locations l ON l.id = ul.location_id
          WHERE ul.user_id = ?1 AND l.active = 1`
      ).bind(row.id).all();
  row.locations = (locs.results || []).map((r) => r.location_id);
  // Removing a location takes it off the tablets. It must not take its
  // records with it: a signed sheet is evidence, and an inspector asking
  // about last month does not care that the cafe has since closed. So
  // reading history is scoped more widely than recording to it.
  const past = row.role === "admin"
    ? await env.DB.prepare(`SELECT id AS location_id FROM locations`).all()
    : await env.DB.prepare(`SELECT location_id FROM user_locations WHERE user_id = ?1`).bind(row.id).all();
  row.readable = (past.results || []).map((r) => r.location_id);
  return row;
}

async function startSession(env, userId) {
  const token = randHex(32);
  await env.DB.prepare(
    `INSERT INTO sessions (token, user_id, expires_at) VALUES (?1, ?2, datetime('now','+12 hours'))`
  ).bind(token, userId).run();
  return token;
}

const setCookie = (token) =>
  `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=43200`;
const clearCookie = () => `${COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;

/* ---------- period key: which sheet an entry belongs to ---------- */
// A period_key says which shape of sheet this is: 2026-12-07 a day,
// 2026-W1201 a week, 2026-12 a month. A day sheet may be signed at close of
// business, which is the normal workflow. A week or month sheet signed while
// its period is still running would lock the station out of the days still to
// come, so that is refused and the reason is returned.
// A sheet is signed once it is finished, the same as the paper one. Signing
// while the period is still running locks the station out of a sheet it still
// needs: sign a daily sheet at 2pm and the 3:30 and 5:30 checks have nowhere
// to go. Reading a sheet is never restricted — only signing waits.
function periodOpen(key, now) {
  const d = now || new Date();
  if (/^\d{4}-\d{2}-\d{2}$/.test(key)) return key === periodKey("day", d) ? "day" : null;
  if (/^\d{4}-W\d{4}$/.test(key)) return key === periodKey("week", d) ? "week" : null;
  if (/^\d{4}-\d{2}$/.test(key)) return key === periodKey("month", d) ? "month" : null;
  return null;
}

// Sheets turn over at midnight in Utah. A Worker's clock is UTC, which would
// start the next day's sheet at 5 or 6 pm.
// How long a recorded line stays editable. Long enough to fix a typo you
// notice, short enough that the record is not rewritten later.
const EDIT_WINDOW_MIN = 20;

const UTAH = new Intl.DateTimeFormat("en-US", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" });

function periodKey(kind, now) {
  const p = {};
  for (const x of UTAH.formatToParts(now || new Date())) p[x.type] = x.value;
  const { year: y, month: m, day } = p;
  if (kind === "month") return `${y}-${m}`;
  if (kind === "week") {
    const t = new Date(Date.UTC(+y, +m - 1, +day));
    t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); // back to Monday
    return `${t.getUTCFullYear()}-W${String(t.getUTCMonth() + 1).padStart(2, "0")}${String(t.getUTCDate()).padStart(2, "0")}`;
  }
  return `${y}-${m}-${day}`;
}

/* ---------- routes ---------- */
async function api(req, env, url) {
  const p = url.pathname.replace(/^\/api/, "");
  const method = req.method;
  const body = method === "POST" || method === "PUT" ? await req.json().catch(() => ({})) : {};

  /* --- one-time admin claim --- */
  if (p === "/setup" && method === "POST") {
    const { token, password } = body;
    if (!token || !password || String(password).length < 8) return bad("A token and a password of at least 8 characters are required.");
    const u = await env.DB.prepare(`SELECT id FROM users WHERE setup_token = ?1 AND setup_token IS NOT NULL`).bind(token).first();
    if (!u) return bad("That setup link is not valid or has already been used.", 403);
    const salt = randHex(16);
    const hash = await hashPassword(password, salt);
    await env.DB.prepare(
      `UPDATE users SET pass_hash = ?1, pass_salt = ?2, setup_token = NULL WHERE id = ?3`
    ).bind(hash, salt, u.id).run();
    const s = await startSession(env, u.id);
    return ok({ ok: true }, { "Set-Cookie": setCookie(s) });
  }

  /* --- auth --- */
  if (p === "/login" && method === "POST") {
    const email = String(body.email || "").trim().toLowerCase();
    const u = await env.DB.prepare(
      `SELECT id, pass_hash, pass_salt, setup_token FROM users WHERE lower(email) = ?1 AND active = 1`
    ).bind(email).first();
    if (!u || !u.pass_hash) return bad("Wrong email or password.", 401);
    const hash = await hashPassword(String(body.password || ""), u.pass_salt);
    if (!same(hash, u.pass_hash)) return bad("Wrong email or password.", 401);
    const s = await startSession(env, u.id);
    return ok({ ok: true }, { "Set-Cookie": setCookie(s) });
  }

  if (p === "/logout" && method === "POST") {
    const t = cookieFrom(req);
    if (t) await env.DB.prepare(`DELETE FROM sessions WHERE token = ?1`).bind(t).run();
    return ok({ ok: true }, { "Set-Cookie": clearCookie() });
  }

  if (p === "/me") {
    const u = await currentUser(req, env);
    return u ? ok(u) : bad("Not signed in.", 401);
  }

  /* --- tablet: locations and their stations/assets, no keys sent to the client --- */
  if (p === "/config") {
    const [locs, stations, assets, off] = await Promise.all([
      env.DB.prepare(`SELECT id, name, unit FROM locations WHERE active = 1 ORDER BY name`).all(),
      env.DB.prepare(`SELECT location_id, name FROM stations ORDER BY id`).all(),
      env.DB.prepare(`SELECT location_id, kind, label FROM assets ORDER BY id`).all(),
      env.DB.prepare(`SELECT location_id, form_code FROM location_forms_off`).all(),
    ]);
    const out = (locs.results || []).map((l) => ({
      ...l,
      stations: (stations.results || []).filter((s) => s.location_id === l.id).map((s) => s.name),
      assets: (assets.results || []).filter((a) => a.location_id === l.id).map((a) => ({ kind: a.kind, label: a.label })),
      // Forms this location does not run. Absence means the form is used.
      off: (off.results || []).filter((o) => o.location_id === l.id).map((o) => o.form_code),
    }));
    return ok({ locations: out });
  }

  /* --- tablet unlock: key is checked here, never shipped to the browser --- */
  if (p === "/unlock" && method === "POST") {
    const row = await env.DB.prepare(`SELECT tablet_key FROM locations WHERE id = ?1 AND active = 1`).bind(body.location || "").first();
    if (!row || !same(String(body.key || ""), row.tablet_key)) return bad("Wrong key.", 403);
    return ok({ ok: true });
  }

  /* --- record an entry --- */
  if (p === "/entries" && method === "POST") {
    const { form_code, location, station = "", asset = "", period = "day", data, initials, flagged, corrective, device } = body;
    if (!form_code || !location || !data) return bad("form_code, location and data are required.");
    const inUse = await env.DB.prepare(`SELECT id FROM locations WHERE id = ?1 AND active = 1`).bind(location).first();
    if (!inUse) return bad("That location is no longer in use.", 409);
    const key = periodKey(period);
    const sheetId = `${form_code}|${location}|${station}|${asset}|${key}`;
    await env.DB.prepare(
      `INSERT OR IGNORE INTO sheets (id, form_code, location_id, station, asset, period_key)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)`
    ).bind(sheetId, form_code, location, station, asset, key).run();
    const locked = await env.DB.prepare(`SELECT status FROM sheets WHERE id = ?1`).bind(sheetId).first();
    if (locked && locked.status === "verified") return bad("That sheet is verified and locked.", 409);
    // The id goes back to the tablet so that editing the same row updates this
    // entry instead of writing a second one.
    const made = await env.DB.prepare(
      `INSERT INTO entries (sheet_id, data, initials, flagged, corrective, device)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6) RETURNING id, created_at`
    ).bind(sheetId, JSON.stringify(data), initials || null, flagged ? 1 : 0, corrective || null, device || null).first();
    return ok({ ok: true, sheet: sheetId, id: made && made.id, created_at: made && made.created_at });
  }

  /* --- a row already saved, edited again on the tablet --- */
  if (p === "/entries/update" && method === "POST") {
    const { id, data, initials, flagged, corrective } = body;
    if (!id || !data) return bad("id and data are required.");
    const row = await env.DB.prepare(
      `SELECT e.id, e.created_at, s.status FROM entries e JOIN sheets s ON s.id = e.sheet_id WHERE e.id = ?1`
    ).bind(id).first();
    if (!row) return bad("No such entry.", 404);
    if (row.status === "verified") return bad("That sheet is signed and locked.", 409);
    // A reading can be corrected while it is still the thing in front of you,
    // not hours or days later. On a monthly sheet every line stayed editable
    // for the whole month, which makes the record something that can be
    // rewritten after the fact rather than what was observed at the time.
    const age = (Date.now() - Date.parse(String(row.created_at).replace(" ", "T") + "Z")) / 60000;
    if (!(age < EDIT_WINDOW_MIN)) {
      return bad(`This entry was recorded ${age < 120 ? Math.round(age) + " minutes" : "over " + Math.round(age / 60) + " hours"} ago and can no longer be changed. Record a new line instead.`, 409);
    }
    await env.DB.prepare(
      `UPDATE entries SET data = ?1, initials = ?2, flagged = ?3, corrective = ?4 WHERE id = ?5`
    ).bind(JSON.stringify(data), initials || null, flagged ? 1 : 0, corrective || null, id).run();
    return ok({ ok: true, id });
  }

  /* --- what is already on today's sheet, so the tablet can show the day --- */
  if (p === "/entries") {
    const sheetId = url.searchParams.get("sheet") || "";
    if (!sheetId) return bad("sheet is required.");
    const sh = await env.DB.prepare(`SELECT id, status, verified_by, verified_at FROM sheets WHERE id = ?1`).bind(sheetId).first();
    if (!sh) return ok({ sheet: null, entries: [] });
    const rows = await env.DB.prepare(
      `SELECT id, data, initials, flagged, corrective, created_at FROM entries WHERE sheet_id = ?1 ORDER BY id`
    ).bind(sheetId).all();
    return ok({ sheet: sh, entries: (rows.results || []).map((r) => ({ ...r, data: JSON.parse(r.data || "{}") })) });
  }

  /* --- public status for one location, so a tablet can show what is done --- */
  if (p === "/status") {
    const loc = url.searchParams.get("location") || "";
    if (!loc) return bad("location is required.");
    const rows = await env.DB.prepare(
      `SELECT s.id, s.form_code, s.station, s.asset, s.period_key, s.status,
              COUNT(e.id) AS entries,
              SUM(CASE WHEN e.flagged = 1 THEN 1 ELSE 0 END) AS flagged,
              SUM(CASE WHEN e.flagged = 1 AND (e.corrective IS NULL OR e.corrective = '') THEN 1 ELSE 0 END) AS blocked,
              SUM(CASE WHEN e.initials IS NULL OR e.initials = '' THEN 1 ELSE 0 END) AS noinit,
              MAX(e.created_at) AS last_entry
         FROM sheets s LEFT JOIN entries e ON e.sheet_id = s.id
        WHERE s.location_id = ?1
        GROUP BY s.id`
    ).bind(loc).all();
    return ok({ sheets: rows.results || [] });
  }

  /* --- everything below needs a signed-in user --- */
  const user = await currentUser(req, env);
  if (!user) return bad("Not signed in.", 401);
  const scope = user.readable.length ? user.readable : ["__none__"];
  const marks = scope.map((_, i) => `?${i + 1}`).join(",");

  if (p === "/sheets") {
    const rows = await env.DB.prepare(
      `SELECT s.id, s.form_code, s.location_id, s.station, s.asset, s.period_key, s.status,
              s.verified_by, s.verified_at, l.name AS location_name, l.active AS location_active,
              COUNT(e.id) AS entries,
              SUM(e.flagged) AS flagged,
              SUM(CASE WHEN e.flagged = 1 AND (e.corrective IS NULL OR e.corrective = '') THEN 1 ELSE 0 END) AS blocked,
              SUM(CASE WHEN e.initials IS NULL OR e.initials = '' THEN 1 ELSE 0 END) AS noinit,
              MAX(e.created_at) AS last_entry
         FROM sheets s LEFT JOIN entries e ON e.sheet_id = s.id
                       LEFT JOIN locations l ON l.id = s.location_id
        WHERE s.location_id IN (${marks})
        GROUP BY s.id
        ORDER BY last_entry DESC NULLS LAST
        LIMIT 500`
    ).bind(...scope).all();
    return ok({ sheets: rows.results || [] });
  }

  if (p.startsWith("/sheet/")) {
    const id = decodeURIComponent(p.slice("/sheet/".length));
    const sheet = await env.DB.prepare(`SELECT * FROM sheets WHERE id = ?1`).bind(id).first();
    if (!sheet || !user.readable.includes(sheet.location_id)) return bad("Not found.", 404);
    const rows = await env.DB.prepare(
      `SELECT id, data, initials, flagged, corrective, device, created_at FROM entries WHERE sheet_id = ?1 ORDER BY created_at`
    ).bind(id).all();
    return ok({ sheet, entries: (rows.results || []).map((r) => ({ ...r, data: JSON.parse(r.data) })) });
  }

  if (p === "/verify" && method === "POST") {
    const sheet = await env.DB.prepare(`SELECT * FROM sheets WHERE id = ?1`).bind(body.sheet || "").first();
    if (!sheet || !user.readable.includes(sheet.location_id)) return bad("Not found.", 404);
    if (sheet.status === "verified") return bad("Already verified.", 409);
    const stillOpen = periodOpen(sheet.period_key);
    if (stillOpen) {
      const when = stillOpen === "day" ? "tomorrow"
        : stillOpen === "week" ? "once the week ends"
        : "once the month ends";
      return bad(
        `This sheet is still being written on (${sheet.period_key}). Signing it now would leave the station nowhere to record for the rest of the ${stillOpen}. Sign it ${when}.`,
        409
      );
    }
    await env.DB.prepare(
      `UPDATE sheets SET status = 'verified', verified_by = ?1, verified_at = datetime('now') WHERE id = ?2`
    ).bind(user.email, sheet.id).run();
    return ok({ ok: true });
  }

  if (p === "/reopen" && method === "POST") {
    if (user.role !== "admin") return bad("Only an admin can reopen a signed sheet.", 403);
    const sheet = await env.DB.prepare(`SELECT * FROM sheets WHERE id = ?1`).bind(body.sheet || "").first();
    if (!sheet) return bad("Not found.", 404);
    if (sheet.status !== "verified") return bad("That sheet is already open.", 409);
    await env.DB.prepare(
      `UPDATE sheets SET status = 'open', verified_by = NULL, verified_at = NULL,
              reopened_by = ?1, reopened_at = datetime('now'), reopen_count = reopen_count + 1
         WHERE id = ?2`
    ).bind(user.email, sheet.id).run();
    return ok({ ok: true });
  }

  /* --- admin only --- */
  if (p.startsWith("/admin")) {
    if (user.role !== "admin") return bad("Admins only.", 403);

    if (p === "/admin/users" && method === "GET") {
      const users = await env.DB.prepare(
        `SELECT id, email, name, role, active, (pass_hash IS NOT NULL) AS has_password, setup_token
           FROM users ORDER BY role, name`
      ).all();
      const links = await env.DB.prepare(`SELECT user_id, location_id FROM user_locations`).all();
      return ok({
        users: (users.results || []).map((u) => ({
          ...u,
          locations: (links.results || []).filter((l) => l.user_id === u.id).map((l) => l.location_id),
        })),
      });
    }

    if (p === "/admin/users" && method === "POST") {
      const email = String(body.email || "").trim().toLowerCase();
      if (!EMAIL.test(email)) return bad("A valid email is required.");
      const exists = await env.DB.prepare(`SELECT active FROM users WHERE lower(email) = ?1`).bind(email).first();
      if (exists) return bad(exists.active ? "That email already has an account." : "That person was removed. Restore them from the Removed list.", 409);
      const id = "u_" + randHex(8);
      const token = randHex(16);
      const role = body.role === "admin" ? "admin" : "manager";
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO users (id, email, name, role, setup_token) VALUES (?1, ?2, ?3, ?4, ?5)`)
          .bind(id, email, clean(body.name) || clean(email.split("@")[0]), role, token),
        ...(body.locations || []).map((loc) =>
          env.DB.prepare(`INSERT OR IGNORE INTO user_locations (user_id, location_id) VALUES (?1, ?2)`).bind(id, loc)),
      ]);
      return ok({ id, setup_token: token });
    }

    if (p.startsWith("/admin/users/") && method === "POST") {
      const id = p.slice("/admin/users/".length);
      const target = await env.DB.prepare(`SELECT id FROM users WHERE id = ?1`).bind(id).first();
      if (!target) return bad("No such person.", 404);
      // Nobody can lock themselves out, so there is always at least one admin.
      if (id === user.id && (body.delete || body.reset || body.active === false || (body.role && body.role !== "admin"))) {
        return bad("You cannot remove, demote or reset your own account.");
      }
      if (body.delete) {
        await env.DB.batch(["sessions WHERE user_id", "user_locations WHERE user_id", "users WHERE id"]
          .map((t) => env.DB.prepare(`DELETE FROM ${t} = ?1`).bind(id)));
        return ok({ ok: true });
      }
      if (body.reset) {
        const token = randHex(16);
        await env.DB.prepare(`UPDATE users SET pass_hash = NULL, pass_salt = NULL, setup_token = ?1 WHERE id = ?2`).bind(token, id).run();
        await env.DB.prepare(`DELETE FROM sessions WHERE user_id = ?1`).bind(id).run();
        return ok({ setup_token: token });
      }
      const stmts = [];
      if (clean(body.name)) stmts.push(env.DB.prepare(`UPDATE users SET name = ?1 WHERE id = ?2`).bind(clean(body.name), id));
      if (body.role === "admin" || body.role === "manager") {
        stmts.push(env.DB.prepare(`UPDATE users SET role = ?1 WHERE id = ?2`).bind(body.role, id));
      }
      if (body.locations) {
        stmts.push(env.DB.prepare(`DELETE FROM user_locations WHERE user_id = ?1`).bind(id));
        for (const loc of body.locations) {
          stmts.push(env.DB.prepare(`INSERT OR IGNORE INTO user_locations (user_id, location_id) VALUES (?1, ?2)`).bind(id, loc));
        }
      }
      if (body.active != null) {
        stmts.push(env.DB.prepare(`UPDATE users SET active = ?1 WHERE id = ?2`).bind(body.active ? 1 : 0, id));
        if (!body.active) stmts.push(env.DB.prepare(`DELETE FROM sessions WHERE user_id = ?1`).bind(id));
      }
      if (stmts.length) await env.DB.batch(stmts);
      return ok({ ok: true });
    }

    if (p === "/admin/locations" && method === "GET") {
      const [locs, stations, assets, off] = await Promise.all([
        env.DB.prepare(`SELECT id, name, unit, active FROM locations WHERE active >= 0 ORDER BY name`).all(),
        env.DB.prepare(`SELECT location_id, name FROM stations ORDER BY id`).all(),
        env.DB.prepare(`SELECT location_id, kind, label FROM assets ORDER BY id`).all(),
        env.DB.prepare(`SELECT location_id, form_code FROM location_forms_off`).all(),
      ]);
      const of = (rows, id) => (rows.results || []).filter((r) => r.location_id === id);
      return ok({
        locations: (locs.results || []).map((l) => ({
          ...l,
          stations: of(stations, l.id).map((s) => s.name),
          cold_units: of(assets, l.id).filter((a) => a.kind === "cold_unit").map((a) => a.label),
          wash_stations: of(assets, l.id).filter((a) => a.kind === "wash_station").map((a) => a.label),
          off: of(off, l.id).map((o) => o.form_code),
        })),
      });
    }

    // Create (/admin/locations) or edit (/admin/locations/:id) a location.
    if ((p === "/admin/locations" || p.startsWith("/admin/locations/")) && method === "POST") {
      let id = p.slice("/admin/locations/".length);
      if (id) {
        const row = await env.DB.prepare(`SELECT id FROM locations WHERE id = ?1 AND active >= 0`).bind(id).first();
        if (!row) return bad("No such location.", 404);
        // Removing or deleting never erases food safety records.
        // active: 1 in use, 0 removed (can be restored), -1 deleted.
        if (body.delete || body.active != null) {
          if (body.delete || !body.active) {
            const others = await env.DB.prepare(`SELECT COUNT(*) AS n FROM locations WHERE active = 1 AND id <> ?1`).bind(id).first();
            if (!others.n) return bad("Keep at least one location.");
          }
          await env.DB.prepare(`UPDATE locations SET active = ?1 WHERE id = ?2`).bind(body.delete ? -1 : body.active ? 1 : 0, id).run();
          // The mapping stays. It is what lets a manager still read that
          // location's past sheets, and it restores their access unchanged
          // if the location is ever brought back.
          return ok({ ok: true });
        }
        // One checkbox in the Settings grid.
        if (body.form != null) {
          const code = clean(body.form);
          if (!code) return bad("form is required.");
          await env.DB.prepare(body.used
            ? `DELETE FROM location_forms_off WHERE location_id = ?1 AND form_code = ?2`
            : `INSERT OR IGNORE INTO location_forms_off (location_id, form_code, turned_off_by) VALUES (?1, ?2, ?3)`
          ).bind(...(body.used ? [id, code] : [id, code, user.email])).run();
          return ok({ ok: true });
        }
      }

      const name = clean(body.name), unit = clean(body.unit), stations = cleanList(body.stations);
      if (!name) return bad("Give the location a name.");
      if (!stations.length) return bad("Add at least one station.");
      const dup = await env.DB.prepare(`SELECT active FROM locations WHERE lower(name) = lower(?1) AND id <> ?2 AND active >= 0`).bind(name, id).first();
      if (dup) return bad(dup.active ? "A location with that name already exists." : "A removed location has that name. Restore it instead.", 409);

      const stmts = [];
      if (id) {
        stmts.push(env.DB.prepare(`UPDATE locations SET name = ?1, unit = ?2 WHERE id = ?3`).bind(name, unit, id));
      } else {
        id = "loc_" + randHex(4);
        const key = String(crypto.getRandomValues(new Uint16Array(1))[0] % 10000).padStart(4, "0");
        stmts.push(env.DB.prepare(`INSERT INTO locations (id, name, unit, tablet_key) VALUES (?1, ?2, ?3, ?4)`).bind(id, name, unit, key));
      }
      stmts.push(env.DB.prepare(`DELETE FROM stations WHERE location_id = ?1`).bind(id));
      for (const s of stations) stmts.push(env.DB.prepare(`INSERT INTO stations (location_id, name) VALUES (?1, ?2)`).bind(id, s));
      stmts.push(env.DB.prepare(`DELETE FROM assets WHERE location_id = ?1`).bind(id));
      for (const [kind, list] of [["cold_unit", body.cold_units], ["wash_station", body.wash_stations]]) {
        for (const label of cleanList(list)) {
          stmts.push(env.DB.prepare(`INSERT INTO assets (location_id, kind, label) VALUES (?1, ?2, ?3)`).bind(id, kind, label));
        }
      }
      // A form already switched off keeps the record of who switched it off.
      const off = cleanList(body.off);
      stmts.push(env.DB.prepare(
        `DELETE FROM location_forms_off WHERE location_id = ?1 AND form_code NOT IN (SELECT value FROM json_each(?2))`
      ).bind(id, JSON.stringify(off)));
      for (const code of off) {
        stmts.push(env.DB.prepare(
          `INSERT OR IGNORE INTO location_forms_off (location_id, form_code, turned_off_by) VALUES (?1, ?2, ?3)`
        ).bind(id, code, user.email));
      }
      await env.DB.batch(stmts);
      return ok({ id });
    }
  }

  return bad("No such endpoint.", 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await api(req, env, url);
      } catch (e) {
        return bad("Server error: " + (e && e.message ? e.message : String(e)), 500);
      }
    }
    return env.ASSETS.fetch(req);
  },
};
