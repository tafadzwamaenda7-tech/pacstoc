import db from "../db/database.js";
import { monthsBack, monthKey, toISODate, round2, safeDiv, clamp } from "../utils/date.js";

/**
 * Demand forecasting engine.
 * - Uses 3/6/12 month historical issue movements
 * - Computes weighted moving average with recent-month bias
 * - Applies simple trend (slope) and seasonal index (same month last year / avg)
 * - Incorporates open job demand (pipeline) for the next 30 days
 */
function trendPerMonthDisplay(t){ return round2(t); }

export function getDemandForecast({ months = 3, locationId = null, itemId = null } = {}) {
  const lookback = 12; // always compute history for seasonality
  const monthKeys = monthsBack(lookback);
  const currentMonth = monthKeys[monthKeys.length - 1];

  const params = [];
  let where = "WHERE m.movement_type = 'issue'";
  if (locationId) { where += " AND m.location_id = ?"; params.push(locationId); }
  if (itemId) { where += " AND m.item_id = ?"; params.push(itemId); }

  const rows = db.prepare(`
    SELECT m.item_id, m.location_id, substr(m.created_at,1,7) as ym, SUM(m.quantity) as qty
    FROM stock_movements m
    ${where}
    GROUP BY m.item_id, m.location_id, substr(m.created_at,1,7)
  `).all(...params);

  // Index historical issues
  const hist = new Map(); // key: itemId|locationId -> { ym: qty }
  for (const r of rows) {
    const k = `${r.item_id}|${r.location_id}`;
    if (!hist.has(k)) hist.set(k, {});
    hist.get(k)[r.ym] = r.qty;
  }

  // Pull items/locations to report on (use stock_levels as the universe)
  const universeParams = [];
  let universeWhere = "WHERE 1=1";
  if (locationId) { universeWhere += " AND sl.location_id = ?"; universeParams.push(locationId); }
  if (itemId) { universeWhere += " AND sl.item_id = ?"; universeParams.push(itemId); }

  const universe = db.prepare(`
    SELECT sl.item_id, sl.location_id, sl.quantity_on_hand, sl.quantity_reserved, sl.quantity_incoming,
           i.sku, i.name as item_name, i.category, i.brand, i.model_compatibility, i.unit_cost,
           i.reorder_point, i.safety_stock, i.min_stock, i.max_stock, i.is_critical,
           l.code as location_code, l.name as location_name, l.city, l.type as location_type,
           l.lead_time_days as transfer_lead_days
    FROM stock_levels sl
    JOIN items i ON i.id = sl.item_id
    JOIN locations l ON l.id = sl.location_id
    ${universeWhere}
    ORDER BY i.name, l.name
  `).all(...universeParams);

  // Open job demand (planned/reserved, not issued) due in next 30/60/90 days
  const jobDemandRows = db.prepare(`
    SELECT jp.item_id, j.location_id,
      SUM(CASE WHEN j.due_date <= date('now', '+30 day') THEN (jp.quantity_required - jp.quantity_issued) ELSE 0 END) as demand_30,
      SUM(CASE WHEN j.due_date <= date('now', '+60 day') THEN (jp.quantity_required - jp.quantity_issued) ELSE 0 END) as demand_60,
      SUM(CASE WHEN j.due_date <= date('now', '+90 day') THEN (jp.quantity_required - jp.quantity_issued) ELSE 0 END) as demand_90,
      SUM(jp.quantity_required - jp.quantity_issued) as demand_total_open
    FROM job_parts jp
    JOIN jobs j ON j.id = jp.job_id
    WHERE j.status IN ('open','in_progress','waiting_parts')
      AND jp.status IN ('planned','reserved')
      AND (jp.quantity_required - jp.quantity_issued) > 0
    GROUP BY jp.item_id, j.location_id
  `).all();
  const jobDemand = new Map();
  for (const r of jobDemandRows) jobDemand.set(`${r.item_id}|${r.location_id}`, r);

  // Upcoming month key for seasonal index
  const now = new Date();
  const nextMonthDate = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 1));
  const nextMonthKey = nextMonthDate.toISOString().slice(0, 7);
  const sameMonthLastYear = `${nextMonthDate.getUTCFullYear() - 1}-${String(nextMonthDate.getUTCMonth() + 1).padStart(2, "0")}`;

  const results = universe.map(u => {
    const k = `${u.item_id}|${u.location_id}`;
    const series = hist.get(k) || {};
    const values12 = monthKeys.map(m => series[m] || 0);
    const last3 = values12.slice(-3);
    const last6 = values12.slice(-6);

    const avg3 = safeDiv(last3.reduce((a,b)=>a+b,0), 3);
    const avg6 = safeDiv(last6.reduce((a,b)=>a+b,0), 6);
    const avg12 = safeDiv(values12.reduce((a,b)=>a+b,0), 12);

    // Trend: simple slope over last 6 months (units per month)
    let trend = 0;
    if (last6.length >= 2) {
      const n = last6.length;
      const meanX = (n - 1) / 2;
      const meanY = safeDiv(last6.reduce((a,b)=>a+b,0), n);
      let num = 0, den = 0;
      last6.forEach((y, i) => { num += (i - meanX) * (y - meanY); den += (i - meanX) * (i - meanX); });
      trend = den === 0 ? 0 : num / den;
    }

    // Seasonal index for next month: same month last year vs overall avg (clamped)
    const lastYearSame = series[sameMonthLastYear] || 0;
    let seasonalIndex = 1;
    if (avg12 > 0 && lastYearSame > 0) {
      seasonalIndex = clamp(lastYearSame / avg12, 0.7, 1.6);
    } else {
      // fallback: compare last 3 months same-quarter-ish average to avg12
      seasonalIndex = avg12 > 0 ? clamp(avg3 / avg12, 0.75, 1.5) : 1;
    }

    // Weighted baseline: prefer selected window but blend with recent signal
    const windowAvg = months <= 3 ? avg3 : months <= 6 ? avg6 : avg12;
    const weightedBaseline = (0.6 * avg3) + (0.3 * avg6) + (0.1 * avg12);
    const baseline = (0.5 * windowAvg) + (0.5 * weightedBaseline);

    // Forecast: baseline adjusted for trend and seasonality
    const trendAdj = clamp(trend, -baseline * 0.3, baseline * 0.3); // cap trend impact
    let forecastNext = Math.max(0, (baseline + trendAdj) * seasonalIndex);

    // Blend in job pipeline for next 30 days (additive signal, softened)
    const jd = jobDemand.get(k) || { demand_30: 0, demand_60: 0, demand_90: 0, demand_total_open: 0 };
    const pipeline30 = jd.demand_30 || 0;
    // If pipeline exceeds statistical forecast, pull forecast up (jobs are concrete demand)
    if (pipeline30 > forecastNext) {
      forecastNext = (0.4 * forecastNext) + (0.6 * pipeline30);
    } else {
      forecastNext = forecastNext + (0.25 * pipeline30); // small uplift for known jobs
    }

    const forecast30 = Math.ceil(forecastNext);
    const forecast60 = Math.ceil(forecastNext * (1 + (trend / Math.max(baseline, 1)) * 0.5) + (Math.max(0, (jd.demand_60 || 0) - pipeline30) * 0.25));
    const forecast90 = Math.ceil(forecastNext * (1 + (trend / Math.max(baseline, 1)) * 1.0) + (Math.max(0, (jd.demand_90 || 0) - (jd.demand_60 || 0)) * 0.25));

    const available = u.quantity_on_hand - u.quantity_reserved;
    const projectedEndOfMonth = available + u.quantity_incoming - forecast30;
    const monthsOfCover = safeDiv(available + u.quantity_incoming, Math.max(forecast30, 1));
    const avgMonthlyUsage = round2(windowAvg);
    const currentMonthUsage = series[currentMonth] || 0;

    // Growth rate vs previous 3-month average
    const prev3 = values12.slice(-6, -3);
    const prev3Avg = safeDiv(prev3.reduce((a,b)=>a+b,0), 3);
    const growthPct = prev3Avg > 0 ? round2(((avg3 - prev3Avg) / prev3Avg) * 100) : (avg3 > 0 ? 100 : 0);

    let demandStatus = "stable";
    if (growthPct > 15) demandStatus = "rising";
    else if (growthPct < -15) demandStatus = "declining";

    let risk = "ok";
    if (projectedEndOfMonth < 0 || available <= 0) risk = "stockout";
    else if (projectedEndOfMonth < u.safety_stock || available <= u.reorder_point) risk = "low";
    else if (projectedEndOfMonth < u.min_stock) risk = "watch";

    // Expected shortage date (simple linear burn)
    let expectedShortageDate = null;
    const dailyUsage = Math.max(forecast30, 1) / 30;
    const usable = available + u.quantity_incoming;
    if (usable <= 0) {
      expectedShortageDate = toISODate();
    } else if (dailyUsage > 0 && usable < forecast30) {
      const days = Math.floor(usable / dailyUsage);
      const d = new Date(); d.setDate(d.getDate() + Math.max(0, days));
      expectedShortageDate = d.toISOString().slice(0,10);
    }

    // Confidence score based on data presence/consistency
    const nonZeroMonths = values12.filter(v => v > 0).length;
    const variance = (() => { const mean = avg12; const sq = values12.reduce((s,v)=>s+Math.pow(v-mean,2),0)/12; return Math.sqrt(sq); })();
    const cv = avg12 > 0 ? variance / avg12 : 1;
    let confidence = 50;
    confidence += Math.min(25, nonZeroMonths * 2); // history depth
    confidence += pipeline30 > 0 ? 10 : 0; // known jobs
    confidence -= Math.min(25, Math.round(cv * 20)); // volatility penalty
    confidence = Math.max(20, Math.min(95, Math.round(confidence)));

    const factors = [];
    if (trendPerMonthDisplay(trend) !== 0) factors.push(`Trend ${trend > 0 ? 'up' : 'down'} ${round2(Math.abs(trend))} units/month`);
    if (seasonalIndex > 1.05) factors.push(`Seasonal uplift x${round2(seasonalIndex)}`);
    if (seasonalIndex < 0.95) factors.push(`Seasonal dip x${round2(seasonalIndex)}`);
    if (pipeline30 > 0) factors.push(`${pipeline30} units required by open jobs (30 days)`);
    if (u.quantity_incoming > 0) factors.push(`${u.quantity_incoming} units already incoming`);
    if (factors.length === 0) factors.push('Based on historical usage average');

    return {
      itemId: u.item_id,
      sku: u.sku,
      itemName: u.item_name,
      category: u.category,
      brand: u.brand,
      modelCompatibility: u.model_compatibility,
      unitCost: u.unit_cost,
      isCritical: !!u.is_critical,
      locationId: u.location_id,
      locationCode: u.location_code,
      locationName: u.location_name,
      city: u.city,
      quantityOnHand: u.quantity_on_hand,
      quantityReserved: u.quantity_reserved,
      quantityIncoming: u.quantity_incoming,
      available,
      reorderPoint: u.reorder_point,
      safetyStock: u.safety_stock,
      minStock: u.min_stock,
      maxStock: u.max_stock,
      avgMonthlyUsage,
      avg3: round2(avg3),
      avg6: round2(avg6),
      avg12: round2(avg12),
      currentMonthUsage,
      trendPerMonth: round2(trend),
      seasonalIndex: round2(seasonalIndex),
      forecastNextMonth: forecast30,
      forecast30Days: forecast30,
      forecast60Days: forecast60,
      forecast90Days: forecast90,
      pipelineDemand30: pipeline30,
      pipelineDemand60: jd.demand_60 || 0,
      pipelineDemand90: jd.demand_90 || 0,
      projectedEndOfMonth,
      monthsOfCover: round2(monthsOfCover),
      expectedShortageDate,
      confidence,
      factors,
      growthPct,
      demandStatus,
      risk,
      history: monthKeys.map((m, i) => ({ month: m, quantity: values12[i] }))
    };
  });

  // Summary aggregates
  const summary = {
    generatedAt: new Date().toISOString(),
    windowMonths: months,
    nextMonth: nextMonthKey,
    totalLines: results.length,
    stockoutRisks: results.filter(r => r.risk === "stockout").length,
    lowRisks: results.filter(r => r.risk === "low").length,
    risingDemand: results.filter(r => r.demandStatus === "rising").length,
    totalForecastUnits30: results.reduce((s, r) => s + r.forecast30Days, 0),
    totalForecastValue30: round2(results.reduce((s, r) => s + (r.forecast30Days * r.unitCost), 0))
  };

  return { summary, items: results };
}

export function getForecastByItem({ months = 3 } = {}) {
  const { items } = getDemandForecast({ months });
  const map = new Map();
  for (const r of items) {
    if (!map.has(r.itemId)) {
      map.set(r.itemId, {
        itemId: r.itemId, sku: r.sku, itemName: r.itemName, category: r.category, brand: r.brand,
        unitCost: r.unitCost, isCritical: !!r.isCritical,
        totalOnHand: 0, totalReserved: 0, totalIncoming: 0, totalAvailable: 0,
        avgMonthlyUsage: 0, forecastNextMonth: 0, forecast30Days: 0, forecast60Days: 0, forecast90Days: 0,
        pipelineDemand30: 0, pipelineDemand60: 0, pipelineDemand90: 0,
        locations: []
      });
    }
    const g = map.get(r.itemId);
    g.totalOnHand += r.quantityOnHand;
    g.totalReserved += r.quantityReserved;
    g.totalIncoming += r.quantityIncoming;
    g.totalAvailable += r.available;
    g.avgMonthlyUsage += r.avgMonthlyUsage;
    g.forecastNextMonth += r.forecastNextMonth;
    g.forecast30Days += r.forecast30Days;
    g.forecast60Days += r.forecast60Days;
    g.forecast90Days += r.forecast90Days;
    g.pipelineDemand30 += r.pipelineDemand30;
    g.pipelineDemand60 += r.pipelineDemand60;
    g.pipelineDemand90 += r.pipelineDemand90;
    g.locations.push(r);
  }
  const list = Array.from(map.values()).map(g => {
    g.avgMonthlyUsage = round2(g.avgMonthlyUsage);
    g.monthsOfCover = round2(safeDiv(g.totalAvailable + g.totalIncoming, Math.max(g.forecast30Days, 1)));
    g.projectedEndOfMonth = g.totalAvailable + g.totalIncoming - g.forecast30Days;
    // aggregate status
    g.risk = g.locations.some(l => l.risk === "stockout") ? "stockout"
      : g.locations.some(l => l.risk === "low") ? "low"
      : g.locations.some(l => l.risk === "watch") ? "watch" : "ok";
    g.demandStatus = g.locations.some(l => l.demandStatus === "rising") ? "rising"
      : g.locations.every(l => l.demandStatus === "declining") ? "declining" : "stable";
    return g;
  }).sort((a,b) => {
    const riskOrder = { stockout: 0, low: 1, watch: 2, ok: 3 };
    return (riskOrder[a.risk] - riskOrder[b.risk]) || (b.forecast30Days - a.forecast30Days);
  });
  return list;
}
