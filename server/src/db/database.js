import { DatabaseSync } from "node:sqlite";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { config, loadEnv } from "../config.js";

loadEnv();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isVercel = !!process.env.VERCEL;
const dataDir = path.join(__dirname, "../../data");
if (!isVercel && !fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

function resolveDbPath() {
  const configured = config.dbPath;
  if (configured) {
    return path.isAbsolute(configured) ? configured : path.resolve(path.join(__dirname, "../../"), configured);
  }
  // Vercel Functions have a read-only app filesystem; only /tmp is writable.
  // It is ephemeral, which is intentional for the demo deployment: data is
  // re-seeded from scratch on each cold start.
  if (isVercel) return path.join("/tmp", "pacstoc.db");
  return path.join(dataDir, "pacstoc.db");
}

export const dbPath = resolveDbPath();
const dbDir = path.dirname(dbPath);
if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });

const db = new DatabaseSync(dbPath);
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

function ensureMigrationsTable() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      applied_at TEXT NOT NULL
    );
  `);
}

function hasMigration(name) {
  return !!db.prepare("SELECT 1 FROM schema_migrations WHERE name = ?").get(name);
}

function recordMigration(name) {
  db.prepare("INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)").run(name, new Date().toISOString());
}

function tableExists(name) {
  return !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?").get(name);
}

const migrations = [
  {
    name: "001_initial_schema",
    up() {
      db.exec(`
        CREATE TABLE IF NOT EXISTS locations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          city TEXT NOT NULL,
          type TEXT NOT NULL CHECK (type IN ('workshop','branch','warehouse')),
          lead_time_days INTEGER NOT NULL DEFAULT 2,
          transfer_cost_per_unit REAL NOT NULL DEFAULT 1.0,
          active INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS suppliers (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          contact_name TEXT,
          email TEXT,
          phone TEXT,
          lead_time_days INTEGER NOT NULL DEFAULT 7,
          reliability_score REAL NOT NULL DEFAULT 0.9
        );

        CREATE TABLE IF NOT EXISTS items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          sku TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          category TEXT NOT NULL,
          brand TEXT NOT NULL,
          model_compatibility TEXT,
          unit_cost REAL NOT NULL,
          reorder_point INTEGER NOT NULL DEFAULT 0,
          safety_stock INTEGER NOT NULL DEFAULT 0,
          min_stock INTEGER NOT NULL DEFAULT 0,
          max_stock INTEGER NOT NULL DEFAULT 0,
          supplier_id INTEGER REFERENCES suppliers(id),
          is_critical INTEGER NOT NULL DEFAULT 0,
          active INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS stock_levels (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          location_id INTEGER NOT NULL REFERENCES locations(id),
          item_id INTEGER NOT NULL REFERENCES items(id),
          quantity_on_hand INTEGER NOT NULL DEFAULT 0,
          quantity_reserved INTEGER NOT NULL DEFAULT 0,
          quantity_incoming INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL,
          UNIQUE(location_id, item_id)
        );

        CREATE TABLE IF NOT EXISTS stock_movements (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          item_id INTEGER NOT NULL REFERENCES items(id),
          location_id INTEGER NOT NULL REFERENCES locations(id),
          movement_type TEXT NOT NULL CHECK (movement_type IN ('issue','receipt','transfer_in','transfer_out','adjustment','return')),
          quantity INTEGER NOT NULL,
          reference_type TEXT,
          reference_id TEXT,
          notes TEXT,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS jobs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          job_number TEXT NOT NULL UNIQUE,
          location_id INTEGER NOT NULL REFERENCES locations(id),
          customer_name TEXT NOT NULL,
          equipment_brand TEXT,
          equipment_model TEXT,
          job_type TEXT NOT NULL CHECK (job_type IN ('warranty','non_warranty','service','maintenance')),
          status TEXT NOT NULL CHECK (status IN ('open','in_progress','waiting_parts','completed','cancelled')),
          opened_at TEXT NOT NULL,
          due_date TEXT,
          closed_at TEXT
        );

        CREATE TABLE IF NOT EXISTS job_parts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          job_id INTEGER NOT NULL REFERENCES jobs(id),
          item_id INTEGER NOT NULL REFERENCES items(id),
          quantity_required INTEGER NOT NULL,
          quantity_issued INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL CHECK (status IN ('planned','reserved','issued','cancelled')) DEFAULT 'planned'
        );

        CREATE TABLE IF NOT EXISTS transfers (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          transfer_number TEXT NOT NULL UNIQUE,
          item_id INTEGER NOT NULL REFERENCES items(id),
          from_location_id INTEGER NOT NULL REFERENCES locations(id),
          to_location_id INTEGER NOT NULL REFERENCES locations(id),
          quantity INTEGER NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('recommended','approved','in_transit','completed','cancelled')) DEFAULT 'recommended',
          reason TEXT,
          requested_by TEXT,
          created_at TEXT NOT NULL,
          completed_at TEXT
        );

        CREATE TABLE IF NOT EXISTS purchase_orders (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          po_number TEXT NOT NULL UNIQUE,
          supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
          item_id INTEGER NOT NULL REFERENCES items(id),
          destination_location_id INTEGER NOT NULL REFERENCES locations(id),
          quantity INTEGER NOT NULL,
          unit_cost REAL NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('recommended','approved','ordered','received','cancelled')) DEFAULT 'recommended',
          expected_date TEXT,
          created_at TEXT NOT NULL,
          received_at TEXT
        );

        CREATE TABLE IF NOT EXISTS alerts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          type TEXT NOT NULL,
          severity TEXT NOT NULL CHECK (severity IN ('info','warning','critical')),
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          location_id INTEGER REFERENCES locations(id),
          item_id INTEGER REFERENCES items(id),
          status TEXT NOT NULL CHECK (status IN ('open','acknowledged','resolved')) DEFAULT 'open',
          channel_email INTEGER NOT NULL DEFAULT 0,
          channel_whatsapp INTEGER NOT NULL DEFAULT 0,
          channel_dashboard INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          resolved_at TEXT
        );

        CREATE TABLE IF NOT EXISTS notification_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          alert_id INTEGER REFERENCES alerts(id),
          channel TEXT NOT NULL CHECK (channel IN ('email','whatsapp','dashboard')),
          recipient TEXT NOT NULL,
          payload TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('queued','sent','failed')),
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS forecast_snapshots (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          snapshot_date TEXT NOT NULL,
          period_key TEXT NOT NULL,
          item_id INTEGER NOT NULL REFERENCES items(id),
          location_id INTEGER NOT NULL REFERENCES locations(id),
          forecast_qty REAL NOT NULL,
          actual_qty REAL,
          created_at TEXT NOT NULL,
          UNIQUE(snapshot_date, period_key, item_id, location_id)
        );

        CREATE INDEX IF NOT EXISTS idx_movements_item_date ON stock_movements(item_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_movements_location_date ON stock_movements(location_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_stock_location_item ON stock_levels(location_id, item_id);
        CREATE INDEX IF NOT EXISTS idx_jobs_location_status ON jobs(location_id, status);
        CREATE INDEX IF NOT EXISTS idx_alerts_status ON alerts(status, created_at);
        CREATE INDEX IF NOT EXISTS idx_snapshots_period ON forecast_snapshots(period_key, item_id, location_id);
      `);
    }
  },
  {
    name: "002_users_audit_idempotency",
    up() {
      db.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          role TEXT NOT NULL CHECK (role IN ('manager','controller','viewer')),
          initials TEXT NOT NULL,
          pin TEXT NOT NULL,
          active INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS audit_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          actor_id INTEGER REFERENCES users(id),
          action TEXT NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id TEXT,
          detail TEXT,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS idempotency_keys (
          key TEXT NOT NULL,
          endpoint TEXT NOT NULL,
          response_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (key, endpoint)
        );

        CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_log(created_at DESC, id DESC);
        CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_log(actor_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_idempotency_created_at ON idempotency_keys(created_at);
      `);
    }
  }
];

export function migrate() {
  ensureMigrationsTable();
  for (const migration of migrations) {
    if (hasMigration(migration.name)) continue;
    db.exec("BEGIN IMMEDIATE");
    try {
      migration.up(db);
      recordMigration(migration.name);
      db.exec("COMMIT");
    } catch (e) {
      try { db.exec("ROLLBACK"); } catch {}
      throw new Error(`Migration ${migration.name} failed: ${e.message}`);
    }
  }
}

export function resetDatabaseFiles() {
  // Only used by scripts/tests with explicit intent.
  for (const suffix of ["", "-wal", "-shm"]) {
    const p = `${dbPath}${suffix}`;
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
}

export function getDbPath() {
  return dbPath;
}

export default db;
