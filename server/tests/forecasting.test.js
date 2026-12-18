import test from "node:test";
import assert from "node:assert/strict";
import db from "../src/db/database.js";
import { getDemandForecast } from "../src/services/forecasting.js";

test("forecasting produces 30/60/90 horizons and shortage date for Harare HP-FU-1102 scenario", () => {
  const item = db.prepare("SELECT id FROM items WHERE sku = 'HP-FU-1102'").get();
  const loc = db.prepare("SELECT id FROM locations WHERE code = 'HRE-WS'").get();
  assert.ok(item?.id);
  assert.ok(loc?.id);

  const result = getDemandForecast({ months: 3, itemId: item.id, locationId: loc.id });
  const row = result.items.find((r) => r.itemId === item.id && r.locationId === loc.id);
  assert.ok(row, "expected forecast row");

  assert.equal(row.quantityOnHand, 2);
  assert.ok(row.forecast30Days > 0);
  assert.ok(row.forecast60Days >= row.forecast30Days);
  assert.ok(row.forecast90Days >= row.forecast60Days);
  assert.equal(row.pipelineDemand30, 6);
  assert.ok(["stockout", "low", "watch", "ok"].includes(row.risk));
  // With only 2 on hand and 6 units in pipeline, this should be at risk
  assert.notEqual(row.risk, "ok");
  assert.ok(typeof row.expectedShortageDate === "string" && row.expectedShortageDate.length === 10);

  // seasonality/trend/confidence fields are present
  assert.equal(typeof row.seasonalIndex, "number");
  assert.equal(typeof row.trendPerMonth, "number");
  assert.equal(typeof row.confidence, "number");
});
