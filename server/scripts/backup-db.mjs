import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { getDbPath } from "../src/db/database.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(__dirname, "..");
const backupsDir = path.join(serverDir, "backups");
if (!fs.existsSync(backupsDir)) fs.mkdirSync(backupsDir, { recursive: true });

const dbPath = getDbPath();
if (!fs.existsSync(dbPath)) {
  console.error(`Database not found at ${dbPath}`);
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const base = path.basename(dbPath, path.extname(dbPath));
const destBase = path.join(backupsDir, `${base}-${stamp}`);

const files = [dbPath, `${dbPath}-wal`, `${dbPath}-shm`];
const copied = [];
for (const src of files) {
  if (!fs.existsSync(src)) continue;
  const suffix = src === dbPath ? path.extname(dbPath) : src.slice(dbPath.length);
  const dest = `${destBase}${suffix}`;
  fs.copyFileSync(src, dest);
  copied.push(dest);
}

console.log(`Backup complete (${copied.length} file(s))`);
for (const p of copied) console.log(`- ${p}`);
