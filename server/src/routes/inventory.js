import express from "express";
import { listLocations, listItems, getItem, listStock, adjustStock, listMovements, listJobs, listSuppliers, listTransfers, createTransfer, updateTransferStatus, listPurchaseOrders, createPurchaseOrder, updatePurchaseOrderStatus, getLocationStockSummary } from "../services/store.js";
import { globalSearch } from "../services/search.js";
import { requireRole } from "../services/auth.js";
import { logAudit } from "../services/audit.js";
import { withIdempotency } from "../services/idempotency.js";
import { asPositiveInt } from "../utils/validate.js";

const router = express.Router();

router.get("/search", (req, res) => {
  res.json(globalSearch(req.query.q, req.query.limit ? Number(req.query.limit) : 20));
});

router.get("/locations", (req, res) => res.json(listLocations()));
router.get("/locations/summary", (_req, res) => res.json(getLocationStockSummary()));
router.get("/items", (req, res) => res.json(listItems({ q: req.query.q, category: req.query.category, brand: req.query.brand })));
router.get("/items/:id", (req, res) => {
  const item = getItem(Number(req.params.id));
  if (!item) return res.status(404).json({ error: "Item not found" });
  res.json(item);
});
router.get("/stock", (req, res) => res.json(listStock({
  locationId: req.query.locationId ? Number(req.query.locationId) : undefined,
  itemId: req.query.itemId ? Number(req.query.itemId) : undefined,
  q: req.query.q
})));
router.post("/stock/adjust", requireRole("manager", "controller"), (req, res, next) => {
  try {
    const result = adjustStock(req.body);
    logAudit({
      actorId: req.actor?.id,
      action: "stock.adjust",
      entityType: "stock_level",
      entityId: result.stockLevelId,
      detail: { ...req.body, result }
    });
    res.json({ ok: true, result });
  } catch (e) { next(e); }
});
router.get("/movements", (req, res) => res.json(listMovements({
  locationId: req.query.locationId ? Number(req.query.locationId) : undefined,
  itemId: req.query.itemId ? Number(req.query.itemId) : undefined,
  limit: req.query.limit ? Number(req.query.limit) : 100
})));
router.get("/jobs", (req, res) => res.json(listJobs({ status: req.query.status, locationId: req.query.locationId ? Number(req.query.locationId) : undefined })));
router.get("/suppliers", (req, res) => res.json(listSuppliers()));

router.get("/transfers", (req, res) => res.json(listTransfers({ status: req.query.status })));
router.post("/transfers", requireRole("manager", "controller"), (req, res, next) => {
  try {
    return withIdempotency(req, res, "POST /api/transfers", () => {
      const transfer = createTransfer(req.body);
      logAudit({ actorId: req.actor?.id, action: "transfer.create", entityType: "transfer", entityId: transfer.id, detail: transfer });
      res.status(201).json(transfer);
    });
  } catch (e) { next(e); }
});
router.patch("/transfers/:id/status", requireRole("manager", "controller"), (req, res, next) => {
  try {
    const id = asPositiveInt(req.params.id, "id");
    const transfer = updateTransferStatus(id, req.body.status);
    logAudit({ actorId: req.actor?.id, action: "transfer.status", entityType: "transfer", entityId: id, detail: { status: req.body.status, transfer } });
    res.json(transfer);
  } catch (e) { next(e); }
});

router.get("/purchase-orders", (req, res) => res.json(listPurchaseOrders({ status: req.query.status })));
router.post("/purchase-orders", requireRole("manager", "controller"), (req, res, next) => {
  try {
    return withIdempotency(req, res, "POST /api/purchase-orders", () => {
      const po = createPurchaseOrder(req.body);
      logAudit({ actorId: req.actor?.id, action: "purchase_order.create", entityType: "purchase_order", entityId: po.id, detail: po });
      res.status(201).json(po);
    });
  } catch (e) { next(e); }
});
router.patch("/purchase-orders/:id/status", requireRole("manager", "controller"), (req, res, next) => {
  try {
    const id = asPositiveInt(req.params.id, "id");
    const po = updatePurchaseOrderStatus(id, req.body.status);
    logAudit({ actorId: req.actor?.id, action: "purchase_order.status", entityType: "purchase_order", entityId: id, detail: { status: req.body.status, purchaseOrder: po } });
    res.json(po);
  } catch (e) { next(e); }
});

export default router;
