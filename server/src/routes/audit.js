import express from "express";
import { listAudit } from "../services/audit.js";

const router = express.Router();

router.get("/", (req, res) => {
  const limit = req.query.limit ? Number(req.query.limit) : 100;
  res.json(listAudit({ limit }));
});

export default router;
