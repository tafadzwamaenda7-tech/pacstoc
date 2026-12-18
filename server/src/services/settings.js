import db from "../db/database.js";
import { toISODate } from "../utils/date.js";

const DEFAULTS = {
  weight_recent_3m: 0.5,
  weight_mid_3m: 0.3,
  weight_old_6m: 0.2,
  transfer_cost_default_per_km: 0, // reserved
  approval_threshold_qty: 10,
  emergency_days_cover: 7,
  default_horizon_days: 30
};

export function getSettings() {
  const rows = db.prepare("SELECT key, value FROM settings").all();
  const out = { ...DEFAULTS };
  for (const r of rows) {
    try { out[r.key] = JSON.parse(r.value); } catch { out[r.key] = r.value; }
  }
  return out;
}

export function updateSettings(patch) {
  const now = new Date().toISOString();
  const stmt = db.prepare("INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at");
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) continue;
      stmt.run(k, JSON.stringify(v), now);
    }
    db.exec("COMMIT");
  } catch (e) { try { db.exec("ROLLBACK"); } catch {} throw e; }
  return getSettings();
}
