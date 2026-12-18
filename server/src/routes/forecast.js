import express from "express";
import { getDemandForecast, getForecastByItem } from "../services/forecasting.js";

const router = express.Router();

router.get("/", (req, res) => {
  const months = Number(req.query.months || 3);
  const locationId = req.query.locationId ? Number(req.query.locationId) : null;
  const itemId = req.query.itemId ? Number(req.query.itemId) : null;
  res.json(getDemandForecast({ months, locationId, itemId }));
});

router.get("/by-item", (req, res) => {
  const months = Number(req.query.months || 3);
  res.json({ items: getForecastByItem({ months }) });
});

export default router;
