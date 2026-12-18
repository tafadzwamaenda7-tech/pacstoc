import db from "../db/database.js";
import { getRedistributionPlan } from "./redistribution.js";
import { getDemandForecast } from "./forecasting.js";
import { toISODate, round2 } from "../utils/date.js";

function insertAlert(stmt, a) {
  // Avoid duplicate open alerts with same type+location+item+title
  const existing = db.prepare(`
    SELECT id FROM alerts WHERE type = ? AND status = 'open'
      AND COALESCE(location_id,0) = COALESCE(?,0)
      AND COALESCE(item_id,0) = COALESCE(?,0)
      AND title = ?
    LIMIT 1
  `).get(a.type, a.location_id || null, a.item_id || null, a.title);
  if (existing) return { id: existing.id, created: false };
  const info = stmt.run(a.type, a.severity, a.title, a.message, a.location_id || null, a.item_id || null, 'open', a.channel_email ? 1 : 0, a.channel_whatsapp ? 1 : 0, 1, toISODate());
  return { id: info.lastInsertRowid, created: true };
}

function logNotification(alertId, channel, recipient, payload, status = 'queued') {
  db.prepare(`INSERT INTO notification_log (alert_id, channel, recipient, payload, status, created_at)
    VALUES (?,?,?,?,?,?)`).run(alertId, channel, recipient, payload, status, new Date().toISOString());
}

export function generateAlerts({ months = 3 } = {}) {
  const { recommendations } = getRedistributionPlan({ months });
  const { items: forecastLines } = getDemandForecast({ months });

  const insert = db.prepare(`
    INSERT INTO alerts (type,severity,title,message,location_id,item_id,status,channel_email,channel_whatsapp,channel_dashboard,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)
  `);

  const created = [];
  let newCount = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    // 1) Shortage / redistribution / procurement alerts
    for (const rec of recommendations) {
      const base = {
        location_id: rec.locationId,
        item_id: rec.itemId,
        channel_email: 1,
        channel_whatsapp: rec.risk === 'stockout' || rec.isCritical ? 1 : 0
      };

      if (rec.resolution === 'redistribute' || rec.resolution === 'redistribute_and_procure') {
        for (const t of rec.transfers) {
          const r = insertAlert(insert, {
            ...base,
            type: 'redistribution',
            severity: rec.risk === 'stockout' ? 'critical' : 'warning',
            title: `Transfer ${t.quantity} x ${rec.sku} to ${rec.locationCode}`,
            message: `Transfer ${t.quantity} unit(s) of ${rec.itemName} (${rec.sku}) from ${t.fromLocationName} to ${rec.locationName}. Reason: ${t.reason}. Estimated transfer cost: $${t.estimatedTransferCost.toFixed(2)}. Lead time: ${t.estimatedLeadDays} day(s).`
          });
          created.push(r.id);
          if (r.created) {
            newCount++;
            logNotification(r.id, 'dashboard', 'Stock Controller', JSON.stringify({ transfer: t }), 'sent');
            logNotification(r.id, 'email', 'stock.controller@firstpack.co.zw', JSON.stringify({ subject: `Redistribution recommended: ${rec.sku}`, transfer: t }), 'queued');
            if (rec.risk === 'stockout' || rec.isCritical) {
              logNotification(r.id, 'whatsapp', '+263770000000', JSON.stringify({ text: `First Pack: Transfer ${t.quantity} ${rec.sku} from ${t.fromLocationCode} to ${t.toLocationCode}.` }), 'queued');
            }
          }
        }
      }

      if (rec.procurement) {
        const p = rec.procurement;
        const r = insertAlert(insert, {
          ...base,
          type: rec.risk === 'stockout' ? 'emergency_procurement' : 'procurement',
          severity: rec.risk === 'stockout' || rec.isCritical ? 'critical' : 'warning',
          title: `Procure ${p.quantity} x ${rec.sku} for ${rec.locationCode}`,
          message: `Purchase ${p.quantity} unit(s) of ${rec.itemName} (${rec.sku}) from ${p.supplierName} for ${rec.locationName}. Reason: ${p.reason}. Estimated cost: $${p.estimatedCost.toFixed(2)}. Expected date: ${p.expectedDate}.`
        });
        created.push(r.id);
        if (r.created) {
          newCount++;
          logNotification(r.id, 'dashboard', 'Procurement Officer', JSON.stringify({ purchase: p }), 'sent');
          logNotification(r.id, 'email', 'procurement@firstpack.co.zw', JSON.stringify({ subject: `Purchase recommendation: ${rec.sku}`, purchase: p }), 'queued');
          if (rec.risk === 'stockout' || rec.isCritical) {
            logNotification(r.id, 'whatsapp', '+263770000000', JSON.stringify({ text: `First Pack: Procure ${p.quantity} ${rec.sku} for ${rec.locationCode}. ETA ${p.expectedDate}.` }), 'queued');
          }
        }
      }

      if (rec.risk === 'stockout') {
        const r = insertAlert(insert, {
          ...base,
          type: 'stockout_risk',
          severity: 'critical',
          title: `Stockout risk: ${rec.sku} at ${rec.locationCode}`,
          message: `${rec.locationName} is projected to run out of ${rec.itemName} (${rec.sku}). On hand: ${rec.quantityOnHand}, reserved: ${rec.quantityReserved}, incoming: ${rec.quantityIncoming}, required (30 days): ${rec.required30}.`
        });
        created.push(r.id);
        if (r.created) newCount++;
      }
    }

    // 2) Demand spike alerts
    for (const line of forecastLines) {
      if (line.growthPct >= 30 && line.avg3 >= 2) {
        const r = insertAlert(insert, {
          type: 'demand_spike',
          severity: line.growthPct >= 60 ? 'warning' : 'info',
          title: `Demand rising: ${line.sku} at ${line.locationCode}`,
          message: `${line.itemName} (${line.sku}) at ${line.locationName} shows ${line.growthPct}% growth vs previous 3-month average. Forecast next month: ${line.forecastNextMonth} units.`,
          location_id: line.locationId,
          item_id: line.itemId,
          channel_email: 0,
          channel_whatsapp: 0
        });
        created.push(r.id);
        if (r.created) newCount++;
      }
    }
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    throw e;
  }
  return { created: newCount, totalMatched: created.length, generatedAt: new Date().toISOString() };
}

export function getAlerts({ status = 'open', severity, q, limit = 100, offset = 0 } = {}) {
  const where = [];
  const params = [];
  if (status && status !== 'all') { where.push("a.status = ?"); params.push(status); }
  if (severity && severity !== 'all') { where.push("a.severity = ?"); params.push(severity); }
  if (q) {
    where.push("(a.title LIKE ? OR a.message LIKE ? OR i.sku LIKE ? OR i.name LIKE ? OR l.code LIKE ? OR l.name LIKE ?)");
    const s = `%${q}%`;
    params.push(s, s, s, s, s, s);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const lim = Math.max(1, Math.min(500, Number(limit) || 100));
  const off = Math.max(0, Number(offset) || 0);
  return db.prepare(`
    SELECT a.*, l.code as location_code, l.name as location_name, i.sku, i.name as item_name
    FROM alerts a
    LEFT JOIN locations l ON l.id = a.location_id
    LEFT JOIN items i ON i.id = a.item_id
    ${whereSql}
    ORDER BY CASE a.severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, a.created_at DESC, a.id DESC
    LIMIT ? OFFSET ?
  `).all(...params, lim, off);
}

export function getAlertCounts() {
  const rows = db.prepare(`
    SELECT
      SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) as open,
      SUM(CASE WHEN status = 'open' AND severity = 'critical' THEN 1 ELSE 0 END) as critical,
      SUM(CASE WHEN status = 'open' AND severity = 'warning' THEN 1 ELSE 0 END) as warning,
      SUM(CASE WHEN status = 'open' AND severity = 'info' THEN 1 ELSE 0 END) as info,
      COUNT(*) as total
    FROM alerts
  `).get();
  return {
    open: rows.open || 0,
    critical: rows.critical || 0,
    warning: rows.warning || 0,
    info: rows.info || 0,
    total: rows.total || 0
  };
}

export function getNotificationLog({ limit = 100 } = {}) {
  return db.prepare(`
    SELECT n.*, a.type as alert_type, a.title as alert_title
    FROM notification_log n
    LEFT JOIN alerts a ON a.id = n.alert_id
    ORDER BY n.created_at DESC
    LIMIT ?
  `).all(limit);
}

export function acknowledgeAlert(id) {
  const info = db.prepare("UPDATE alerts SET status = 'acknowledged' WHERE id = ? AND status = 'open'").run(id);
  return info.changes;
}

export function resolveAlert(id) {
  const info = db.prepare("UPDATE alerts SET status = 'resolved', resolved_at = ? WHERE id = ? AND status != 'resolved'").run(toISODate(), id);
  return info.changes;
}

export function bulkUpdateAlerts(ids, action) {
  const cleanIds = Array.isArray(ids) ? ids.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0) : [];
  if (cleanIds.length === 0) return { updated: 0, ids: [] };
  const placeholders = cleanIds.map(() => "?").join(",");
  let info;
  if (action === "acknowledge") {
    info = db.prepare(`UPDATE alerts SET status = 'acknowledged' WHERE status = 'open' AND id IN (${placeholders})`).run(...cleanIds);
  } else if (action === "resolve") {
    info = db.prepare(`UPDATE alerts SET status = 'resolved', resolved_at = ? WHERE status != 'resolved' AND id IN (${placeholders})`).run(toISODate(), ...cleanIds);
  } else {
    throw new Error("Unsupported bulk action");
  }
  return { updated: info.changes, ids: cleanIds };
}
