import express from "express";
import { getStockAging, getSupplierIntelligence, getWarrantyAnalysis, getProcurementForecast, getDemandHeatmap, simulate, getDecisionExplanation, snapshotForecastAccuracy, getForecastAccuracy } from "../services/intelligence.js";

const router = express.Router();
router.get("/aging", (_req, res) => res.json(getStockAging()));
router.get("/suppliers-intelligence", (_req, res) => res.json(getSupplierIntelligence()));
router.get("/warranty-analysis", (_req, res) => res.json(getWarrantyAnalysis()));
router.get("/procurement-forecast", (req, res) => res.json(getProcurementForecast({ months: Number(req.query.months || 3) })));
router.get("/heatmap", (_req, res) => res.json(getDemandHeatmap()));
router.post("/simulate", (req, res) => res.json(simulate(req.body || {})));
router.get("/decision-explanation", (req, res) => res.json(getDecisionExplanation(req.query.itemId, req.query.locationId)));
router.post("/forecast-accuracy/snapshot", (_req, res) => res.json(snapshotForecastAccuracy()));
router.get("/forecast-accuracy", (_req, res) => res.json(getForecastAccuracy()));
export default router;
