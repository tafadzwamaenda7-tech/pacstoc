import test from "node:test";
import assert from "node:assert/strict";
import db from "../src/db/database.js";
import { getRedistributionPlan } from "../src/services/redistribution.js";

test("redistribution recommends transfer for Harare HP-FU-1102 scenario and protects donor stock", () => {
  const item = db.prepare("SELECT id, sku FROM items WHERE sku = 'HP-FU-1102'").get();
  const harare = db.prepare("SELECT id, code FROM locations WHERE code = 'HRE-WS'").get();
  assert.ok(item);
  assert.ok(harare);

  const plan = getRedistributionPlan({ months: 3, itemId: item.id, locationId: harare.id });
  assert.ok(Array.isArray(plan.recommendations));
  const rec = plan.recommendations.find((r) => r.itemId === item.id && r.locationId === harare.id);
  assert.ok(rec, "expected recommendation for Harare fuser scenario");
  assert.equal(rec.sku, "HP-FU-1102");
  assert.ok(rec.transfers.length >= 1, "expected at least one transfer suggestion");

  // Bulawayo has 15 in seed and should be the top donor
  const fromBulawayo = rec.transfers.find((t) => t.fromLocationCode === "BYO-BR");
  assert.ok(fromBulawayo, "expected transfer from Bulawayo");
  assert.ok(fromBulawayo.quantity > 0);
  assert.equal(fromBulawayo.toLocationCode, "HRE-WS");
  assert.ok(rec.resolution === "redistribute" || rec.resolution === "redistribute_and_procure");
});

test("redistribution donor selection leaves donor above safety/min stock floor", () => {
  const item = db.prepare("SELECT id FROM items WHERE sku = 'HP-FU-1102'").get();
  const plan = getRedistributionPlan({ months: 3, itemId: item.id });
  // all transfer recommendations for this item should not drain donor below safety floor
  for (const t of plan.transferRecommendations.filter((x) => x.itemId === item.id)) {
    const donorStock = db.prepare("SELECT quantity_on_hand, quantity_reserved FROM stock_levels WHERE location_id = ? AND item_id = ?").get(
      db.prepare("SELECT id FROM locations WHERE code = ?").get(t.fromLocationCode).id,
      item.id
    );
    const itemRow = db.prepare("SELECT safety_stock, min_stock FROM items WHERE id = ?").get(item.id);
    // donorAvailableAfter was calculated as on_hand - qty - reserved (approx in service), should not be below -safety
    assert.ok(donorStock.quantity_on_hand - t.quantity >= 0, "transfer must not create negative stock");
    // and should generally retain at least min/safety (service computes mustRetain); this is a soft invariant check
    assert.ok(donorStock.quantity_on_hand - t.quantity >= Math.max(0, Math.min(itemRow.safety_stock, donorStock.quantity_on_hand)), "donor retains some protected floor");
  }
});
