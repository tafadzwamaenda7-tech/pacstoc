import db from "../db/database.js";
import { getForecastByItem, getDemandForecast } from "./forecasting.js";
import { getRedistributionPlan } from "./redistribution.js";
import { round2, toISODate, monthKey } from "../utils/date.js";

export function getDashboardOverview({ months = 3 } = {}) {
  const forecast = getForecastByItem({ months });
  const { summary: planSummary, recommendations, transferRecommendations, procurementRecommendations } = getRedistributionPlan({ months });
  const alerts = db.prepare(`
    SELECT severity, COUNT(*) as count FROM alerts WHERE status = 'open' GROUP BY severity
  `).all();
  const alertCounts = { critical: 0, warning: 0, info: 0 };
  for (const a of alerts) alertCounts[a.severity] = a.count;

  const totals = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM items WHERE active = 1) as item_count,
      (SELECT COUNT(*) FROM locations WHERE active = 1) as location_count,
      (SELECT COALESCE(SUM(sl.quantity_on_hand * i.unit_cost),0) FROM stock_levels sl JOIN items i ON i.id = sl.item_id) as stock_value,
      (SELECT COALESCE(SUM(sl.quantity_on_hand),0) FROM stock_levels sl) as units_on_hand,
      (SELECT COUNT(*) FROM jobs WHERE status IN ('open','in_progress','waiting_parts')) as open_jobs
  `).get();

  const recentMovements = db.prepare(`
    SELECT m.*, i.sku, i.name as item_name, l.code as location_code, l.name as location_name
    FROM stock_movements m
    JOIN items i ON i.id = m.item_id
    JOIN locations l ON l.id = m.location_id
    ORDER BY m.created_at DESC, m.id DESC
    LIMIT 8
  `).all();

  // Fast / slow movers (last 90 days issued qty)
  const movers = db.prepare(`
    SELECT i.id as item_id, i.sku, i.name as item_name, i.category, i.brand,
           COALESCE(SUM(m.quantity),0) as issued_90d
    FROM items i
    LEFT JOIN stock_movements m ON m.item_id = i.id AND m.movement_type='issue' AND m.created_at >= date('now','-90 day')
    WHERE i.active = 1
    GROUP BY i.id
    ORDER BY issued_90d DESC
  `).all();
  const fastMovers = movers.slice(0, 5);
  const slowMovers = [...movers].sort((a,b) => a.issued_90d - b.issued_90d).slice(0, 5);

  // Demand by location (last 30 days issued)
  const demandByLocation = db.prepare(`
    SELECT l.id as location_id, l.code, l.name, l.city,
           COALESCE(SUM(m.quantity),0) as issued_30d,
           COALESCE(SUM(m.quantity * i.unit_cost),0) as value_30d
    FROM locations l
    LEFT JOIN stock_movements m ON m.location_id = l.id AND m.movement_type='issue' AND m.created_at >= date('now','-30 day')
    LEFT JOIN items i ON i.id = m.item_id
    WHERE l.active = 1
    GROUP BY l.id
    ORDER BY issued_30d DESC
  `).all();

  // Stock value by location
  const valueByLocation = db.prepare(`
    SELECT l.id as location_id, l.code, l.name, l.city,
           COALESCE(SUM(sl.quantity_on_hand),0) as units,
           COALESCE(SUM(sl.quantity_on_hand * i.unit_cost),0) as value
    FROM locations l
    LEFT JOIN stock_levels sl ON sl.location_id = l.id
    LEFT JOIN items i ON i.id = sl.item_id
    WHERE l.active = 1
    GROUP BY l.id
    ORDER BY value DESC
  `).all();

  // Monthly demand trend (last 6 months, network total issued units)
  const trendRows = db.prepare(`
    SELECT substr(created_at,1,7) as ym, SUM(quantity) as qty
    FROM stock_movements
    WHERE movement_type='issue' AND created_at >= date('now','-180 day')
    GROUP BY substr(created_at,1,7)
    ORDER BY ym ASC
  `).all();

  // Category demand (last 90 days)
  const categoryDemand = db.prepare(`
    SELECT i.category, COALESCE(SUM(m.quantity),0) as qty
    FROM stock_movements m
    JOIN items i ON i.id = m.item_id
    WHERE m.movement_type='issue' AND m.created_at >= date('now','-90 day')
    GROUP BY i.category
    ORDER BY qty DESC
  `).all();

  const stockoutRisks = forecast.filter(f => f.risk === 'stockout').length;
  const lowRisks = forecast.filter(f => f.risk === 'low').length;

  return {
    generatedAt: new Date().toISOString(),
    kpis: {
      itemCount: totals.item_count,
      locationCount: totals.location_count,
      stockValue: round2(totals.stock_value),
      unitsOnHand: totals.units_on_hand,
      openJobs: totals.open_jobs,
      stockoutRisks,
      lowRisks,
      transferRecommendations: planSummary.transferActions,
      procurementRecommendations: planSummary.procurementActions,
      estimatedProcurementCost: planSummary.estimatedProcurementCost,
      estimatedTransferCost: planSummary.estimatedTransferCost,
      openAlerts: alertCounts.critical + alertCounts.warning + alertCounts.info,
      criticalAlerts: alertCounts.critical
    },
    alertCounts,
    recommendations: recommendations.slice(0, 8),
    transferRecommendations: transferRecommendations.slice(0, 8),
    procurementRecommendations: procurementRecommendations.slice(0, 8),
    fastMovers,
    slowMovers,
    demandByLocation: demandByLocation.map(r => ({ ...r, value_30d: round2(r.value_30d) })),
    valueByLocation: valueByLocation.map(r => ({ ...r, value: round2(r.value) })),
    demandTrend: trendRows,
    categoryDemand,
    recentMovements
  };
}

export function getPerformance({ months = 6 } = {}) {
  // Inventory turnover proxy: issued last 90d / avg stock on hand
  const stock = db.prepare(`
    SELECT i.id, i.sku, i.name, i.category, i.brand, i.unit_cost,
           SUM(sl.quantity_on_hand) as on_hand
    FROM items i
    JOIN stock_levels sl ON sl.item_id = i.id
    GROUP BY i.id
  `).all();
  const issued = db.prepare(`
    SELECT item_id, SUM(quantity) as issued_90d
    FROM stock_movements
    WHERE movement_type='issue' AND created_at >= date('now','-90 day')
    GROUP BY item_id
  `).all();
  const issuedMap = new Map(issued.map(r => [r.item_id, r.issued_90d]));

  const performance = stock.map(s => {
    const issued90 = issuedMap.get(s.id) || 0;
    const avgMonthly = issued90 / 3;
    const monthsCover = avgMonthly > 0 ? round2(s.on_hand / avgMonthly) : (s.on_hand > 0 ? 99 : 0);
    const annualizedTurnover = avgMonthly > 0 ? round2((avgMonthly * 12) / Math.max(s.on_hand, 1)) : 0;
    const status = issued90 === 0 ? 'dead' : monthsCover > 6 ? 'slow' : monthsCover < 1 ? 'fast' : 'healthy';
    return { ...s, issued_90d: issued90, avgMonthlyDemand: round2(avgMonthly), monthsCover, annualizedTurnover, status, stockValue: round2(s.on_hand * s.unit_cost) };
  }).sort((a,b) => b.issued_90d - a.issued_90d);

  const deadStock = performance.filter(p => p.status === 'dead');
  const slowStock = performance.filter(p => p.status === 'slow');
  const fastStock = performance.filter(p => p.status === 'fast');

  const totals = {
    totalSkus: performance.length,
    deadStockCount: deadStock.length,
    slowStockCount: slowStock.length,
    fastStockCount: fastStock.length,
    deadStockValue: round2(deadStock.reduce((s,p) => s + p.stockValue, 0)),
    slowStockValue: round2(slowStock.reduce((s,p) => s + p.stockValue, 0)),
    totalStockValue: round2(performance.reduce((s,p) => s + p.stockValue, 0))
  };

  return { totals, items: performance };
}

export function getStockAging() {
  // Ageing based on last receipt date per item/location. Qty without receipt history treated as 90+.
  const rows = db.prepare(`
    SELECT sl.location_id, sl.item_id, sl.quantity_on_hand, i.sku, i.name as item_name, i.category, i.brand, i.unit_cost,
           l.code as location_code, l.name as location_name,
           (SELECT MAX(created_at) FROM stock_movements m WHERE m.item_id=sl.item_id AND m.location_id=sl.location_id AND m.movement_type IN ('receipt','transfer_in','return')) as last_receipt,
           (SELECT MAX(created_at) FROM stock_movements m WHERE m.item_id=sl.item_id AND m.location_id=sl.location_id AND m.movement_type='issue') as last_issue
    FROM stock_levels sl
    JOIN items i ON i.id = sl.item_id
    JOIN locations l ON l.id = sl.location_id
    WHERE sl.quantity_on_hand > 0
  `).all();
  const today = new Date();
  const buckets = { '0-30': { label: '0-30 days', units: 0, value: 0 }, '31-60': { label: '31-60 days', units: 0, value: 0 }, '61-90': { label: '61-90 days', units: 0, value: 0 }, '90+': { label: '90+ days', units: 0, value: 0 } };
  const items = rows.map(r => {
    const ref = r.last_receipt || r.last_issue || null;
    const ageDays = ref ? Math.max(0, Math.floor((today - new Date(ref + 'T00:00:00')) / 86400000)) : 999;
    const bucket = ageDays <= 30 ? '0-30' : ageDays <= 60 ? '31-60' : ageDays <= 90 ? '61-90' : '90+';
    const value = round2(r.quantity_on_hand * r.unit_cost);
    buckets[bucket].units += r.quantity_on_hand;
    buckets[bucket].value = round2(buckets[bucket].value + value);
    return { ...r, ageDays, bucket, value, last_receipt: r.last_receipt, last_issue: r.last_issue };
  }).sort((a,b) => b.ageDays - a.ageDays || b.value - a.value);
  return { buckets: Object.entries(buckets).map(([key, v]) => ({ key, ...v })), items };
}

export function getSupplierIntelligence() {
  const suppliers = db.prepare(`
    SELECT s.*,
      (SELECT COUNT(*) FROM purchase_orders po WHERE po.supplier_id=s.id) as po_count,
      (SELECT COUNT(*) FROM purchase_orders po WHERE po.supplier_id=s.id AND po.status='received') as received_count,
      (SELECT COALESCE(SUM(quantity*unit_cost),0) FROM purchase_orders po WHERE po.supplier_id=s.id AND po.status!='cancelled') as spend,
      (SELECT COALESCE(SUM(quantity),0) FROM purchase_orders po WHERE po.supplier_id=s.id AND po.status!='cancelled') as units_ordered
    FROM suppliers s ORDER BY s.name
  `).all();
  const items = db.prepare(`
    SELECT s.id as supplier_id, s.name as supplier_name, i.sku, i.name as item_name, i.unit_cost
    FROM items i JOIN suppliers s ON s.id = i.supplier_id
    ORDER BY s.name, i.name
  `).all();
  return { suppliers: suppliers.map(s => ({ ...s, spend: round2(s.spend) })), items };
}

export function getWarrantyAnalysis() {
  const byType = db.prepare(`
    SELECT j.job_type,
      COUNT(DISTINCT j.id) as jobs,
      COALESCE(SUM(jp.quantity_required - jp.quantity_issued),0) as parts_required,
      COALESCE(SUM((jp.quantity_required - jp.quantity_issued) * i.unit_cost),0) as est_cost
    FROM jobs j
    LEFT JOIN job_parts jp ON jp.job_id=j.id AND jp.status IN ('planned','reserved')
    LEFT JOIN items i ON i.id=jp.item_id
    WHERE j.status IN ('open','in_progress','waiting_parts')
    GROUP BY j.job_type
  `).all().map(r => ({ ...r, est_cost: round2(r.est_cost) }));
  const byLocationType = db.prepare(`
    SELECT l.name as location_name, j.job_type,
      COALESCE(SUM(jp.quantity_required - jp.quantity_issued),0) as parts_required
    FROM jobs j
    JOIN locations l ON l.id=j.location_id
    LEFT JOIN job_parts jp ON jp.job_id=j.id AND jp.status IN ('planned','reserved')
    WHERE j.status IN ('open','in_progress','waiting_parts')
    GROUP BY l.id, j.job_type
    ORDER BY l.name
  `).all();
  return { byType, byLocationType };
}

export function getProcurementForecast({ months = 3 } = {}) {
  const { procurementRecommendations } = getRedistributionPlan({ months });
  const byMonth = new Map();
  const bySupplier = new Map();
  for (const p of procurementRecommendations) {
    const m = (p.expectedDate || toISODate()).slice(0,7);
    byMonth.set(m, (byMonth.get(m) || 0) + p.estimatedCost);
    const s = p.supplierName || 'Unassigned';
    bySupplier.set(s, (bySupplier.get(s) || 0) + p.estimatedCost);
  }
  const pendingPOs = db.prepare(`
    SELECT po.*, s.name as supplier_name, i.sku, i.name as item_name, l.name as destination_name
    FROM purchase_orders po
    JOIN suppliers s ON s.id=po.supplier_id
    JOIN items i ON i.id=po.item_id
    JOIN locations l ON l.id=po.destination_location_id
    WHERE po.status IN ('recommended','approved','ordered')
    ORDER BY po.expected_date ASC
  `).all().map(p => ({ ...p, total_cost: round2(p.quantity * p.unit_cost) }));
  return {
    recommendations: procurementRecommendations,
    projectedByMonth: Array.from(byMonth.entries()).sort().map(([month, cost]) => ({ month, cost: round2(cost) })),
    projectedBySupplier: Array.from(bySupplier.entries()).map(([supplier, cost]) => ({ supplier, cost: round2(cost) })).sort((a,b)=>b.cost-a.cost),
    pendingPOs,
    totalProjected: round2(procurementRecommendations.reduce((s,p)=>s+p.estimatedCost,0)),
    totalPending: round2(pendingPOs.reduce((s,p)=>s+p.total_cost,0))
  };
}

export function getDemandHeatmap() {
  const rows = db.prepare(`
    SELECT l.id as location_id, l.code, l.name as location_name, l.city,
           i.id as item_id, i.sku, i.name as item_name, i.category,
           COALESCE(SUM(m.quantity),0) as qty_30d
    FROM locations l
    CROSS JOIN items i
    LEFT JOIN stock_movements m ON m.location_id=l.id AND m.item_id=i.id AND m.movement_type='issue' AND m.created_at >= date('now','-30 day')
    WHERE l.active=1 AND i.active=1
    GROUP BY l.id, i.id
    HAVING qty_30d > 0
    ORDER BY qty_30d DESC
  `).all();
  const locations = db.prepare("SELECT id, code, name FROM locations WHERE active=1 ORDER BY name").all();
  const items = db.prepare("SELECT id, sku, name FROM items WHERE active=1 ORDER BY name").all();
  return { rows, locations, items };
}

export function simulate({ demandMultiplier = 1, supplierDelayDays = 0, extraJobs = 0, transferFromLocationId = null, transferToLocationId = null, itemId = null, transferQty = 0 }) {
  // What-if: clone key numbers from forecast/redistribution and apply modifiers. No DB writes.
  const base = getRedistributionPlan({ months: 3 });
  const adjusted = base.recommendations.map(r => {
    const mult = Number(demandMultiplier || 1);
    const extra = (itemId && r.itemId === Number(itemId) && r.locationId === Number(transferToLocationId || r.locationId)) ? Number(extraJobs || 0) : 0;
    const required30 = Math.ceil((r.required30 || 0) * mult) + extra;
    const transferDelta = (itemId && r.itemId === Number(itemId) && r.locationId === Number(transferToLocationId)) ? Number(transferQty || 0)
      : (itemId && r.itemId === Number(itemId) && r.locationId === Number(transferFromLocationId)) ? -Number(transferQty || 0)
      : 0;
    const available = (r.available || 0) + transferDelta;
    const netPosition = available + (r.quantityIncoming || 0);
    const targetLevel = Math.max(required30, r.reorderPoint || 0) + (r.safetyStock || 0);
    const shortage = Math.max(0, targetLevel - netPosition);
    return { ...r, simulatedRequired30: required30, simulatedAvailable: available, simulatedShortage: shortage, simulatedRisk: shortage > 0 ? (available <= 0 ? 'stockout' : 'low') : 'ok' };
  });
  const delayed = base.procurementRecommendations.map(p => ({ ...p, simulatedExpectedDate: p.expectedDate ? addDaysSafe(p.expectedDate, Number(supplierDelayDays)) : p.expectedDate, supplierDelayDays: Number(supplierDelayDays) }));
  const simulatedShortageLines = adjusted.filter(r => r.simulatedShortage > 0).length;
  const simulatedUnitsShort = adjusted.reduce((sum,r)=>sum + Number(r.simulatedShortage || 0), 0);
  return {
    inputs: { demandMultiplier, supplierDelayDays, extraJobs, transferFromLocationId, transferToLocationId, itemId, transferQty },
    baseSummary: base.summary,
    adjustedRecommendations: adjusted.filter(r => r.simulatedShortage > 0 || r.shortage > 0).slice(0, 50),
    delayedProcurement: delayed,
    impact: {
      baseShortageLines: base.recommendations.length,
      simulatedShortageLines,
      simulatedUnitsShort,
      baseProcurementCost: base.summary.estimatedProcurementCost,
    }
  };
}
function addDaysSafe(dateStr, days) { const d = new Date(dateStr+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+days); return d.toISOString().slice(0,10); }

export function getDecisionExplanation(itemId, locationId) {
  const plan = getRedistributionPlan({ months: 3, itemId: Number(itemId), locationId: Number(locationId) });
  const rec = plan.recommendations[0];
  if (!rec) return { found: false, message: 'No shortage/risk detected for this item at this location. Current stock and incoming supply cover projected demand.' };
  const reasons = [];
  reasons.push(`${rec.locationName} has ${rec.quantityOnHand} on hand, ${rec.quantityReserved} reserved, ${rec.quantityIncoming} incoming (available ${rec.available}).`);
  reasons.push(`Projected/committed requirement for next 30 days is ${rec.required30} units (forecast ${rec.forecast30Days}, job pipeline ${rec.pipelineDemand30}).`);
  reasons.push(`Calculated shortage before action: ${rec.shortage} units (risk: ${rec.risk}).`);
  if (rec.transfers.length) {
    for (const t of rec.transfers) reasons.push(`Transfer ${t.quantity} from ${t.fromLocationName} (${t.donorAvailableBefore} on hand before transfer, ${t.donorAvailableAfter} available after) to ${t.toLocationName}. Est. transfer cost $${t.estimatedTransferCost.toFixed(2)}, lead ${t.estimatedLeadDays} day(s). Donor retains protected stock for its own demand/safety.`);
  } else {
    reasons.push('No safe surplus found in other locations after protecting donor safety stock, reserved stock, and near-term demand.');
  }
  if (rec.procurement) reasons.push(`Procure ${rec.procurement.quantity} units from ${rec.procurement.supplierName} (lead ${rec.procurement.supplierLeadDays} days, ETA ${rec.procurement.expectedDate}, est. $${rec.procurement.estimatedCost.toFixed(2)}). Reason: ${rec.procurement.reason}.`);
  return { found: true, recommendation: rec, reasons, decision: rec.resolution };
}

export function snapshotForecastAccuracy() {
  // Store current month's forecast snapshot per item/location; compare previous snapshots to actual issues.
  const { items } = getDemandForecast({ months: 3 });
  const today = toISODate();
  const period = today.slice(0,7);
  const insert = db.prepare(`INSERT OR REPLACE INTO forecast_snapshots (snapshot_date,period_key,item_id,location_id,forecast_qty,actual_qty,created_at)
    VALUES (?,?,?,?,?,?,?)`);
  const actualStmt = db.prepare(`SELECT COALESCE(SUM(quantity),0) as qty FROM stock_movements WHERE movement_type='issue' AND item_id=? AND location_id=? AND substr(created_at,1,7)=?`);
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const r of items) {
      const actual = actualStmt.get(r.itemId, r.locationId, period).qty;
      insert.run(today, period, r.itemId, r.locationId, r.forecast30Days, actual, new Date().toISOString());
    }
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
  return { saved: items.length, period, snapshotDate: today };
}

export function getForecastAccuracy() {
  // Compare stored forecast snapshots to actuals for past/current periods.
  const rows = db.prepare(`
    SELECT fs.period_key, i.sku, i.name as item_name, l.code as location_code, l.name as location_name,
           fs.forecast_qty, COALESCE((SELECT SUM(quantity) FROM stock_movements m WHERE m.movement_type='issue' AND m.item_id=fs.item_id AND m.location_id=fs.location_id AND substr(m.created_at,1,7)=fs.period_key),0) as actual_qty
    FROM forecast_snapshots fs
    JOIN items i ON i.id=fs.item_id
    JOIN locations l ON l.id=fs.location_id
    WHERE fs.snapshot_date = (SELECT MAX(snapshot_date) FROM forecast_snapshots fs2 WHERE fs2.period_key=fs.period_key)
    ORDER BY fs.period_key DESC, ABS(fs.forecast_qty - actual_qty) DESC
    LIMIT 200
  `).all();
  const summary = {};
  for (const r of rows) {
    const k = r.period_key;
    if (!summary[k]) summary[k] = { period: k, lines: 0, forecastTotal: 0, actualTotal: 0, absError: 0 };
    summary[k].lines += 1;
    summary[k].forecastTotal += Number(r.forecast_qty || 0);
    summary[k].actualTotal += Number(r.actual_qty || 0);
    summary[k].absError += Math.abs(Number(r.forecast_qty || 0) - Number(r.actual_qty || 0));
  }
  const summaryList = Object.values(summary).map(s => ({ ...s, accuracyPct: s.actualTotal > 0 ? round2(Math.max(0, 100 - (s.absError / s.actualTotal) * 100)) : null, bias: round2(s.forecastTotal - s.actualTotal) })).sort((a,b)=>b.period.localeCompare(a.period));
  return { summary: summaryList, rows: rows.map(r => ({ ...r, error: round2(Number(r.forecast_qty)-Number(r.actual_qty)), absError: round2(Math.abs(Number(r.forecast_qty)-Number(r.actual_qty))) })) };
}
