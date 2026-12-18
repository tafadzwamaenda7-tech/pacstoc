import db from "../db/database.js";

export function logAudit({ actorId = null, action, entityType, entityId = null, detail = null }) {
  if (!action || !entityType) return null;
  const detailStr = detail == null ? null : (typeof detail === "string" ? detail : JSON.stringify(detail));
  const info = db.prepare(`
    INSERT INTO audit_log (actor_id, action, entity_type, entity_id, detail, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(actorId ?? null, String(action), String(entityType), entityId == null ? null : String(entityId), detailStr, new Date().toISOString());
  return info.lastInsertRowid;
}

export function listAudit({ limit = 100 } = {}) {
  const lim = Math.max(1, Math.min(500, Number(limit) || 100));
  return db.prepare(`
    SELECT a.id, a.actor_id, a.action, a.entity_type, a.entity_id, a.detail, a.created_at,
           u.name as actor_name, u.role as actor_role
    FROM audit_log a
    LEFT JOIN users u ON u.id = a.actor_id
    ORDER BY a.created_at DESC, a.id DESC
    LIMIT ?
  `).all(lim).map(r => ({
    ...r,
    detail: parseDetail(r.detail)
  }));
}

function parseDetail(detail) {
  if (detail == null) return null;
  try { return JSON.parse(detail); } catch { return detail; }
}
