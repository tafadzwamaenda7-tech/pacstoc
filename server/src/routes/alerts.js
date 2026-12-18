import express from "express";
import { generateAlerts, getAlerts, getAlertCounts, getNotificationLog, acknowledgeAlert, resolveAlert, bulkUpdateAlerts } from "../services/alerts.js";
import { requireRole } from "../services/auth.js";
import { logAudit } from "../services/audit.js";
import { badRequest } from "../utils/validate.js";

const router = express.Router();

router.get("/", (req, res) => {
  const limit = req.query.limit ? Number(req.query.limit) : 100;
  const offset = req.query.offset ? Number(req.query.offset) : 0;
  res.json(getAlerts({
    status: req.query.status || 'open',
    severity: req.query.severity || undefined,
    q: req.query.q || undefined,
    limit,
    offset
  }));
});

router.get("/counts", (_req, res) => {
  res.json(getAlertCounts());
});

router.post("/generate", requireRole("manager", "controller"), (req, res, next) => {
  try {
    const months = Number(req.query.months || req.body?.months || 3);
    const result = generateAlerts({ months });
    logAudit({ actorId: req.actor?.id, action: "alerts.generate", entityType: "alert", entityId: null, detail: { months, ...result } });
    res.json(result);
  } catch (e) { next(e); }
});

router.get("/notifications", (req, res) => {
  res.json(getNotificationLog({ limit: req.query.limit ? Number(req.query.limit) : 100 }));
});

router.patch("/:id/acknowledge", requireRole("manager", "controller"), (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw badRequest("id must be a positive integer");
    const updated = acknowledgeAlert(id);
    logAudit({ actorId: req.actor?.id, action: "alert.acknowledge", entityType: "alert", entityId: id, detail: { updated } });
    res.json({ updated });
  } catch (e) { next(e); }
});

router.patch("/:id/resolve", requireRole("manager", "controller"), (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw badRequest("id must be a positive integer");
    const updated = resolveAlert(id);
    logAudit({ actorId: req.actor?.id, action: "alert.resolve", entityType: "alert", entityId: id, detail: { updated } });
    res.json({ updated });
  } catch (e) { next(e); }
});

router.post("/bulk", requireRole("manager", "controller"), (req, res, next) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const action = String(req.body?.action || "");
    if (!ids.length) throw badRequest("ids must be a non-empty array");
    if (!['acknowledge', 'resolve'].includes(action)) throw badRequest("action must be acknowledge or resolve");
    const result = bulkUpdateAlerts(ids, action);
    logAudit({ actorId: req.actor?.id, action: "alert.bulk", entityType: "alert", entityId: null, detail: { action, ...result } });
    res.json(result);
  } catch (e) { next(e); }
});

export default router;
