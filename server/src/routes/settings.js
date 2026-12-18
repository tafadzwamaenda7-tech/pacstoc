import express from "express";
import { getSettings, updateSettings } from "../services/settings.js";
import { requireRole } from "../services/auth.js";
import { logAudit } from "../services/audit.js";

const router = express.Router();
router.get("/", (_req, res) => res.json(getSettings()));
router.put("/", requireRole("manager"), (req, res, next) => {
  try {
    const before = getSettings();
    const after = updateSettings(req.body || {});
    logAudit({ actorId: req.actor?.id, action: "settings.update", entityType: "settings", entityId: "global", detail: { changedKeys: Object.keys(req.body || {}), before, after } });
    res.json(after);
  } catch (e) { next(e); }
});
export default router;
