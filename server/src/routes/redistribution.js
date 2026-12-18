import express from "express";
import { getRedistributionPlan } from "../services/redistribution.js";

const router = express.Router();

router.get("/plan", (req, res) => {
  const months = Number(req.query.months || 3);
  const locationId = req.query.locationId ? Number(req.query.locationId) : null;
  const itemId = req.query.itemId ? Number(req.query.itemId) : null;
  res.json(getRedistributionPlan({ months, locationId, itemId }));
});

export default router;
