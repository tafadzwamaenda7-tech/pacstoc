import express from "express";
import { getDashboardOverview, getPerformance } from "../services/intelligence.js";

const router = express.Router();

router.get("/overview", (req, res) => {
  const months = Number(req.query.months || 3);
  res.json(getDashboardOverview({ months }));
});

router.get("/performance", (req, res) => {
  const months = Number(req.query.months || 6);
  res.json(getPerformance({ months }));
});

export default router;
