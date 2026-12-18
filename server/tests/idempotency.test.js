import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { spawnSync } from "node:child_process";

function runNode(code, env = {}) {
  const res = spawnSync(process.execPath, ["--input-type=module", "-e", code], {
    cwd: "C:/Users/tafadzwa/Desktop/pacstoc/server",
    env: { ...process.env, ...env },
    encoding: "utf8"
  });
  return res;
}

test("idempotency replays stored response for duplicate PO create (temp DB)", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pacstoc-test-"));
  const dbPath = path.join(tmpDir, "test.db");
  const code = `
    import db, { migrate } from './src/db/database.js';
    import { seed } from './src/db/seed.js';
    import { createPurchaseOrder } from './src/services/store.js';
    import { getIdempotentResponse, saveIdempotentResponse } from './src/services/idempotency.js';
    migrate();
    seed();
    const supplier = db.prepare('SELECT id FROM suppliers ORDER BY id LIMIT 1').get().id;
    const item = db.prepare('SELECT id, unit_cost FROM items WHERE sku = ?').get('HP-FU-1102');
    const loc = db.prepare('SELECT id FROM locations WHERE code = ?').get('HRE-WS').id;
    const endpoint = 'POST /api/purchase-orders';
    const key = 'test-key-1';
    const payload = { poNumber:'PO-IDEMP-1', supplierId:supplier, itemId:item.id, destinationLocationId:loc, quantity:5, unitCost:item.unit_cost, status:'approved', expectedDate:'2026-12-30' };
    const first = createPurchaseOrder(payload);
    saveIdempotentResponse(endpoint, key, { __status: 201, __body: first });
    const replay = getIdempotentResponse(endpoint, key);
    let duplicateError = null;
    try { createPurchaseOrder(payload); } catch (e) { duplicateError = e.message; }
    console.log(JSON.stringify({ firstId: first.id, replayStatus: replay.__status, replayId: replay.__body.id, duplicateError }));
  `;
  const res = runNode(code, { DB_PATH: dbPath });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const line = res.stdout.trim().split(/\r?\n/).pop();
  const out = JSON.parse(line);
  assert.equal(out.replayStatus, 201);
  assert.equal(out.firstId, out.replayId);
  assert.match(out.duplicateError, /po_number already exists/);
});

test("idempotency replays stored response for duplicate transfer create (temp DB)", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pacstoc-test-"));
  const dbPath = path.join(tmpDir, "test.db");
  const code = `
    import db, { migrate } from './src/db/database.js';
    import { seed } from './src/db/seed.js';
    import { createTransfer } from './src/services/store.js';
    import { getIdempotentResponse, saveIdempotentResponse } from './src/services/idempotency.js';
    migrate();
    seed();
    const item = db.prepare('SELECT id FROM items WHERE sku = ?').get('HP-FU-1102').id;
    const fromId = db.prepare('SELECT id FROM locations WHERE code = ?').get('BYO-BR').id;
    const toId = db.prepare('SELECT id FROM locations WHERE code = ?').get('HRE-WS').id;
    const endpoint = 'POST /api/transfers';
    const key = 'test-key-2';
    const payload = { transferNumber:'TRF-IDEMP-1', itemId:item, fromLocationId:fromId, toLocationId:toId, quantity:1, status:'approved', reason:'test' };
    const first = createTransfer(payload);
    saveIdempotentResponse(endpoint, key, { __status: 201, __body: first });
    const replay = getIdempotentResponse(endpoint, key);
    let duplicateError = null;
    try { createTransfer(payload); } catch (e) { duplicateError = e.message; }
    console.log(JSON.stringify({ firstId: first.id, replayStatus: replay.__status, replayId: replay.__body.id, duplicateError }));
  `;
  const res = runNode(code, { DB_PATH: dbPath });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const line = res.stdout.trim().split(/\r?\n/).pop();
  const out = JSON.parse(line);
  assert.equal(out.replayStatus, 201);
  assert.equal(out.firstId, out.replayId);
  assert.match(out.duplicateError, /transfer_number already exists/);
});
