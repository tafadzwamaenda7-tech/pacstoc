import express from "express";
import { listUsers, authenticateUser } from "../services/auth.js";
import { logAudit } from "../services/audit.js";
import { badRequest } from "../utils/validate.js";

const router = express.Router();

router.get("/users", (_req, res) => {
  res.json(listUsers());
});

router.get("/me", (req, res) => {
  if (!req.actor) return res.status(404).json({ error: "No active user found" });
  res.json({ id: req.actor.id, name: req.actor.name, role: req.actor.role, initials: req.actor.initials });
});

router.post("/login", (req, res) => {
  const userId = Number(req.body?.userId);
  const pin = String(req.body?.pin ?? "");
  if (!Number.isInteger(userId) || userId <= 0) throw badRequest("userId must be a positive integer");
  if (!pin) throw badRequest("pin is required");
  const user = authenticateUser(userId, pin);
  if (!user) return res.status(401).json({ error: "Invalid user or PIN." });
  logAudit({ actorId: user.id, action: "login", entityType: "user", entityId: user.id, detail: { role: user.role } });
  res.json({ ok: true, user: { id: user.id, name: user.name, role: user.role, initials: user.initials } });
});

export default router;
