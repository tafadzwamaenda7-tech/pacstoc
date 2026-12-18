import { migrate, resetDatabaseFiles, getDbPath } from "../src/db/database.js";
import { seed } from "../src/db/seed.js";
import { generateAlerts } from "../src/services/alerts.js";
import { loadEnv } from "../src/config.js";

loadEnv();

const force = process.argv.includes("--force");
if (!force) {
  console.error("Refusing to reset DB without --force. Usage: node scripts/reset-db.mjs --force");
  console.error(`Target DB: ${getDbPath()}`);
  process.exit(2);
}

resetDatabaseFiles();
migrate();
const seedResult = seed();
const alerts = generateAlerts({ months: 3 });
console.log(`Database reset complete at ${getDbPath()}`);
console.log(seedResult.message);
console.log(`Alerts generated: ${alerts.created}`);
