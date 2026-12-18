import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { spawnSync } from "node:child_process";

test("auth resolves default manager and logs audit in temp DB", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pacstoc-test-"));
  const dbPath = path.join(tmpDir, "test.db");
  const code = `
    import db, { migrate } from './src/db/database.js';
    import { seed } from './src/db/seed.js';
    import { resolveActor, authenticateUser } from './src/services/auth.js';
    import { logAudit, listAudit } from './src/services/audit.js';
    migrate();
    seed();
    const actor = resolveActor({ headers: {} });
    const bad = authenticateUser(actor.id, '0000');
    const good = authenticateUser(actor.id, '1234');
    logAudit({ actorId: good.id, action: 'test.action', entityType: 'test', entityId: '1', detail: { ok: true } });
    const audit = listAudit({ limit: 10 });
    console.log(JSON.stringify({ actor, bad: !!bad, good: { id: good.id, role: good.role }, auditTop: audit[0] }));
  `;
  const res = spawnSync(process.execPath, ["--input-type=module", "-e", code], {
    cwd: "C:/Users/tafadzwa/Desktop/pacstoc/server",
    env: { ...process.env, DB_PATH: dbPath },
    encoding: "utf8"
  });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const line = res.stdout.trim().split(/\r?\n/).pop();
  const out = JSON.parse(line);
  assert.equal(out.actor.role, "manager");
  assert.equal(out.bad, false);
  assert.equal(out.good.role, "manager");
  assert.equal(out.auditTop.action, "test.action");
  assert.equal(out.auditTop.actor_name, "Amina Ndlovu");
});
