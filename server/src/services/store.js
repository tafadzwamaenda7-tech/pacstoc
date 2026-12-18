import db from "../db/database.js";
import { toISODate, round2 } from "../utils/date.js";
import { asInt, asPositiveInt, asNonNegativeInt, asOptionalString, badRequest, notFound, conflict } from "../utils/validate.js";

export function listLocations() {
  return db.prepare(`
    SELECT l.*,
      (SELECT COALESCE(SUM(sl.quantity_on_hand),0) FROM stock_levels sl WHERE sl.location_id = l.id) as total_units,
      (SELECT COALESCE(SUM(sl.quantity_on_hand * i.unit_cost),0) FROM stock_levels sl JOIN items i ON i.id=sl.item_id WHERE sl.location_id = l.id) as stock_value
    FROM locations l
    ORDER BY l.type, l.name
  `).all().map(r => ({ ...r, stock_value: round2(r.stock_value) }));
}

export function getLocation(id) {
  return db.prepare("SELECT * FROM locations WHERE id = ?").get(id);
}

export function listItems({ q, category, brand } = {}) {
  let where = "WHERE i.active = 1";
  const params = [];
  if (q) { where += " AND (i.sku LIKE ? OR i.name LIKE ? OR i.brand LIKE ? OR i.model_compatibility LIKE ?)"; const s = `%${q}%`; params.push(s,s,s,s); }
  if (category) { where += " AND i.category = ?"; params.push(category); }
  if (brand) { where += " AND i.brand = ?"; params.push(brand); }
  return db.prepare(`
    SELECT i.*, s.name as supplier_name,
      (SELECT COALESCE(SUM(sl.quantity_on_hand),0) FROM stock_levels sl WHERE sl.item_id = i.id) as total_on_hand,
      (SELECT COALESCE(SUM(sl.quantity_reserved),0) FROM stock_levels sl WHERE sl.item_id = i.id) as total_reserved,
      (SELECT COALESCE(SUM(sl.quantity_incoming),0) FROM stock_levels sl WHERE sl.item_id = i.id) as total_incoming
    FROM items i
    LEFT JOIN suppliers s ON s.id = i.supplier_id
    ${where}
    ORDER BY i.name
  `).all(...params);
}

export function getItem(id) {
  return db.prepare(`
    SELECT i.*, s.name as supplier_name, s.lead_time_days as supplier_lead_time
    FROM items i LEFT JOIN suppliers s ON s.id = i.supplier_id WHERE i.id = ?
  `).get(id);
}

export function listStock({ locationId, itemId, q } = {}) {
  let where = "WHERE 1=1";
  const params = [];
  if (locationId) { where += " AND sl.location_id = ?"; params.push(locationId); }
  if (itemId) { where += " AND sl.item_id = ?"; params.push(itemId); }
  if (q) { where += " AND (i.sku LIKE ? OR i.name LIKE ? OR l.name LIKE ?)"; const s=`%${q}%`; params.push(s,s,s); }
  return db.prepare(`
    SELECT sl.*, i.sku, i.name as item_name, i.category, i.brand, i.unit_cost, i.reorder_point, i.safety_stock, i.min_stock,
           l.code as location_code, l.name as location_name, l.city,
           (sl.quantity_on_hand - sl.quantity_reserved) as available
    FROM stock_levels sl
    JOIN items i ON i.id = sl.item_id
    JOIN locations l ON l.id = sl.location_id
    ${where}
    ORDER BY l.name, i.name
  `).all(...params);
}

function runTx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
}

const MOVEMENT_TYPES = ['issue','receipt','transfer_in','transfer_out','adjustment','return'];
const PO_STATUSES = ['recommended','approved','ordered','received','cancelled'];
const TRANSFER_STATUSES = ['recommended','approved','in_transit','completed','cancelled'];
const PO_TRANSITIONS = {
  recommended: ['approved', 'cancelled'],
  approved: ['ordered', 'cancelled'],
  ordered: ['received', 'cancelled'],
  received: [],
  cancelled: []
};
const TRANSFER_TRANSITIONS = {
  recommended: ['approved', 'cancelled'],
  approved: ['in_transit', 'cancelled'],
  in_transit: ['completed', 'cancelled'],
  completed: [],
  cancelled: []
};

function requireRecord(table, id, label) {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  if (!row) throw notFound(`${label} not found`);
  return row;
}

function requireStockRow(locationId, itemId) {
  const row = db.prepare("SELECT * FROM stock_levels WHERE location_id = ? AND item_id = ?").get(locationId, itemId);
  if (!row) throw badRequest("Stock record not found for location/item");
  return row;
}

function ensurePositiveQty(value, name = "quantity") {
  const q = asInt(value, { name, min: 1 });
  return q;
}

function assertTransition(current, next, transitions, label) {
  if (current === next) return;
  const allowed = transitions[current] || [];
  if (!allowed.includes(next)) {
    throw badRequest(`${label} cannot transition from ${current} to ${next}`);
  }
}

export function adjustStock({ locationId, itemId, quantity, movementType, notes, referenceType, referenceId }) {
  const locId = asPositiveInt(locationId, "locationId");
  const itmId = asPositiveInt(itemId, "itemId");
  const mType = String(movementType || "");
  if (!MOVEMENT_TYPES.includes(mType)) throw badRequest(`movementType must be one of: ${MOVEMENT_TYPES.join(", ")}`);
  const qRaw = Number(quantity);
  if (!Number.isFinite(qRaw) || qRaw === 0) throw badRequest("quantity must be a non-zero number");
  if (!Number.isInteger(qRaw)) throw badRequest("quantity must be an integer");
  if (mType !== 'adjustment' && qRaw < 0) throw badRequest("quantity must be positive for this movement type");

  const now = toISODate();
  return runTx(() => {
    requireRecord("locations", locId, "Location");
    requireRecord("items", itmId, "Item");
    const row = requireStockRow(locId, itmId);
    let onHand = row.quantity_on_hand;
    let incoming = row.quantity_incoming;
    let reserved = row.quantity_reserved;
    const q = qRaw;
    if (mType === 'issue' || mType === 'transfer_out') onHand -= Math.abs(q);
    else if (mType === 'receipt' || mType === 'transfer_in' || mType === 'return') onHand += Math.abs(q);
    else if (mType === 'adjustment') onHand += q; // signed adjustment
    if (onHand < 0) throw badRequest("Adjustment would result in negative stock on hand");
    db.prepare("UPDATE stock_levels SET quantity_on_hand=?, quantity_reserved=?, quantity_incoming=?, updated_at=? WHERE id=?")
      .run(onHand, reserved, incoming, now, row.id);
    const info = db.prepare(`INSERT INTO stock_movements (item_id,location_id,movement_type,quantity,reference_type,reference_id,notes,created_at)
      VALUES (?,?,?,?,?,?,?,?)`).run(itmId, locId, mType, Math.abs(q), asOptionalString(referenceType, "referenceType", 100) || 'manual', asOptionalString(referenceId, "referenceId", 100), asOptionalString(notes, "notes", 500), now);
    return { stockLevelId: row.id, locationId: locId, itemId: itmId, quantity_on_hand: onHand, movementId: info.lastInsertRowid, movementType: mType, quantity: Math.abs(q) };
  });
}

export function listMovements({ locationId, itemId, limit = 100 } = {}) {
  let where = "WHERE 1=1";
  const params = [];
  if (locationId) { where += " AND m.location_id = ?"; params.push(locationId); }
  if (itemId) { where += " AND m.item_id = ?"; params.push(itemId); }
  params.push(limit);
  return db.prepare(`
    SELECT m.*, i.sku, i.name as item_name, l.code as location_code, l.name as location_name
    FROM stock_movements m
    JOIN items i ON i.id = m.item_id
    JOIN locations l ON l.id = m.location_id
    ${where}
    ORDER BY m.created_at DESC, m.id DESC
    LIMIT ?
  `).all(...params);
}

export function listJobs({ status, locationId } = {}) {
  let where = "WHERE 1=1";
  const params = [];
  if (status) { where += " AND j.status = ?"; params.push(status); }
  if (locationId) { where += " AND j.location_id = ?"; params.push(locationId); }
  return db.prepare(`
    SELECT j.*, l.code as location_code, l.name as location_name
    FROM jobs j JOIN locations l ON l.id = j.location_id
    ${where}
    ORDER BY CASE j.status WHEN 'waiting_parts' THEN 0 WHEN 'open' THEN 1 WHEN 'in_progress' THEN 2 ELSE 3 END, j.due_date ASC
  `).all(...params).map(j => {
    const parts = db.prepare(`
      SELECT jp.*, i.sku, i.name as item_name
      FROM job_parts jp JOIN items i ON i.id = jp.item_id WHERE jp.job_id = ?
    `).all(j.id);
    return { ...j, parts };
  });
}

export function listSuppliers() {
  return db.prepare("SELECT * FROM suppliers ORDER BY name").all();
}

function generateTransferNumber() {
  const d = toISODate().replace(/-/g, "");
  const n = db.prepare("SELECT COUNT(*) + 1 as n FROM transfers WHERE transfer_number LIKE ?").get(`TRF-${d}-%`).n;
  return `TRF-${d}-${String(n).padStart(4, "0")}`;
}
function generatePoNumber() {
  const d = toISODate().replace(/-/g, "");
  const n = db.prepare("SELECT COUNT(*) + 1 as n FROM purchase_orders WHERE po_number LIKE ?").get(`PO-${d}-%`).n;
  return `PO-${d}-${String(n).padStart(4, "0")}`;
}

export function listTransfers({ status } = {}) {
  let where = "WHERE 1=1";
  const params = [];
  if (status) { where += " AND t.status = ?"; params.push(status); }
  return db.prepare(`
    SELECT t.*, i.sku, i.name as item_name,
           lf.code as from_code, lf.name as from_name,
           lt.code as to_code, lt.name as to_name
    FROM transfers t
    JOIN items i ON i.id = t.item_id
    JOIN locations lf ON lf.id = t.from_location_id
    JOIN locations lt ON lt.id = t.to_location_id
    ${where}
    ORDER BY t.created_at DESC, t.id DESC
  `).all(...params);
}

export function getTransferById(id) {
  return db.prepare(`
    SELECT t.*, i.sku, i.name as item_name,
           lf.code as from_code, lf.name as from_name,
           lt.code as to_code, lt.name as to_name
    FROM transfers t
    JOIN items i ON i.id = t.item_id
    JOIN locations lf ON lf.id = t.from_location_id
    JOIN locations lt ON lt.id = t.to_location_id
    WHERE t.id = ?
  `).get(id);
}

export function createTransfer(payload) {
  const now = toISODate();
  const itemId = asPositiveInt(payload.itemId, "itemId");
  const fromLocationId = asPositiveInt(payload.fromLocationId, "fromLocationId");
  const toLocationId = asPositiveInt(payload.toLocationId, "toLocationId");
  if (fromLocationId === toLocationId) throw badRequest("fromLocationId and toLocationId must be different");
  const quantity = ensurePositiveQty(payload.quantity, "quantity");
  const status = payload.status ? String(payload.status) : 'approved';
  if (!TRANSFER_STATUSES.includes(status)) throw badRequest(`status must be one of: ${TRANSFER_STATUSES.join(", ")}`);
  if (!['recommended','approved'].includes(status)) throw badRequest("New transfers may only be created as recommended or approved");
  const reason = asOptionalString(payload.reason, "reason", 500);
  const requestedBy = asOptionalString(payload.requestedBy, "requestedBy", 100) || 'System';
  const transferNumber = asOptionalString(payload.transferNumber, "transferNumber", 100) || generateTransferNumber();

  return runTx(() => {
    requireRecord("items", itemId, "Item");
    requireRecord("locations", fromLocationId, "From location");
    requireRecord("locations", toLocationId, "To location");
    requireStockRow(fromLocationId, itemId);
    requireStockRow(toLocationId, itemId);
    const existing = db.prepare("SELECT id FROM transfers WHERE transfer_number = ?").get(transferNumber);
    if (existing) throw conflict("transfer_number already exists");
    const info = db.prepare(`
      INSERT INTO transfers (transfer_number,item_id,from_location_id,to_location_id,quantity,status,reason,requested_by,created_at)
      VALUES (?,?,?,?,?,?,?,?,?)
    `).run(transferNumber, itemId, fromLocationId, toLocationId, quantity, status, reason, requestedBy, now);
    return getTransferById(info.lastInsertRowid);
  });
}

export function updateTransferStatus(id, status) {
  const transferId = asPositiveInt(id, "id");
  const nextStatus = String(status || "");
  if (!TRANSFER_STATUSES.includes(nextStatus)) throw badRequest(`status must be one of: ${TRANSFER_STATUSES.join(", ")}`);
  const now = toISODate();
  return runTx(() => {
    const t = db.prepare("SELECT * FROM transfers WHERE id = ?").get(transferId);
    if (!t) throw notFound("Transfer not found");
    const prev = t.status;
    if (prev === nextStatus) return getTransferById(transferId);
    assertTransition(prev, nextStatus, TRANSFER_TRANSITIONS, "Transfer");

    if (nextStatus === 'completed' && prev !== 'completed') {
      const from = db.prepare("SELECT * FROM stock_levels WHERE location_id=? AND item_id=?").get(t.from_location_id, t.item_id);
      const to = db.prepare("SELECT * FROM stock_levels WHERE location_id=? AND item_id=?").get(t.to_location_id, t.item_id);
      if (!from || !to) throw badRequest("Stock record missing for transfer");
      if (from.quantity_on_hand < t.quantity) throw badRequest("Insufficient stock at source location");
      db.prepare("UPDATE stock_levels SET quantity_on_hand = quantity_on_hand - ?, updated_at=? WHERE id=?").run(t.quantity, now, from.id);
      db.prepare("UPDATE stock_levels SET quantity_on_hand = quantity_on_hand + ?, updated_at=? WHERE id=?").run(t.quantity, now, to.id);
      db.prepare(`INSERT INTO stock_movements (item_id,location_id,movement_type,quantity,reference_type,reference_id,notes,created_at)
        VALUES (?,?,?,?,?,?,?,?)`).run(t.item_id, t.from_location_id, 'transfer_out', t.quantity, 'transfer', t.transfer_number, `Transfer to location ${t.to_location_id}`, now);
      db.prepare(`INSERT INTO stock_movements (item_id,location_id,movement_type,quantity,reference_type,reference_id,notes,created_at)
        VALUES (?,?,?,?,?,?,?,?)`).run(t.item_id, t.to_location_id, 'transfer_in', t.quantity, 'transfer', t.transfer_number, `Transfer from location ${t.from_location_id}`, now);
    }

    db.prepare("UPDATE transfers SET status=?, completed_at=? WHERE id=?").run(nextStatus, nextStatus === 'completed' ? now : t.completed_at, transferId);
    return getTransferById(transferId);
  });
}

export function listPurchaseOrders({ status } = {}) {
  let where = "WHERE 1=1";
  const params = [];
  if (status) { where += " AND po.status = ?"; params.push(status); }
  return db.prepare(`
    SELECT po.*, i.sku, i.name as item_name, s.name as supplier_name,
           l.code as destination_code, l.name as destination_name
    FROM purchase_orders po
    JOIN items i ON i.id = po.item_id
    JOIN suppliers s ON s.id = po.supplier_id
    JOIN locations l ON l.id = po.destination_location_id
    ${where}
    ORDER BY po.created_at DESC, po.id DESC
  `).all(...params).map(r => ({ ...r, total_cost: round2(r.quantity * r.unit_cost) }));
}

export function getPurchaseOrderById(id) {
  const r = db.prepare(`
    SELECT po.*, i.sku, i.name as item_name, s.name as supplier_name,
           l.code as destination_code, l.name as destination_name
    FROM purchase_orders po
    JOIN items i ON i.id = po.item_id
    JOIN suppliers s ON s.id = po.supplier_id
    JOIN locations l ON l.id = po.destination_location_id
    WHERE po.id = ?
  `).get(id);
  if (!r) return null;
  return { ...r, total_cost: round2(r.quantity * r.unit_cost) };
}

export function createPurchaseOrder(payload) {
  const now = toISODate();
  const supplierId = asPositiveInt(payload.supplierId, "supplierId");
  const itemId = asPositiveInt(payload.itemId, "itemId");
  const destinationLocationId = asPositiveInt(payload.destinationLocationId, "destinationLocationId");
  const quantity = ensurePositiveQty(payload.quantity, "quantity");
  const unitCost = Number(payload.unitCost);
  if (!Number.isFinite(unitCost) || unitCost < 0) throw badRequest("unitCost must be a non-negative number");
  const status = payload.status ? String(payload.status) : 'approved';
  if (!PO_STATUSES.includes(status)) throw badRequest(`status must be one of: ${PO_STATUSES.join(", ")}`);
  if (!['recommended','approved','ordered'].includes(status)) throw badRequest("New purchase orders may only be created as recommended, approved, or ordered");
  const expectedDate = asOptionalString(payload.expectedDate, "expectedDate", 30);
  const poNumber = asOptionalString(payload.poNumber, "poNumber", 100) || generatePoNumber();

  return runTx(() => {
    requireRecord("suppliers", supplierId, "Supplier");
    requireRecord("items", itemId, "Item");
    requireRecord("locations", destinationLocationId, "Destination location");
    requireStockRow(destinationLocationId, itemId);
    const existing = db.prepare("SELECT id FROM purchase_orders WHERE po_number = ?").get(poNumber);
    if (existing) throw conflict("po_number already exists");
    const info = db.prepare(`
      INSERT INTO purchase_orders (po_number,supplier_id,item_id,destination_location_id,quantity,unit_cost,status,expected_date,created_at)
      VALUES (?,?,?,?,?,?,?,?,?)
    `).run(poNumber, supplierId, itemId, destinationLocationId, quantity, unitCost, status, expectedDate, now);
    // mark incoming for approved/ordered (and recommended treated as planned incoming visibility) but not received/cancelled
    if (status !== 'received' && status !== 'cancelled') {
      db.prepare("UPDATE stock_levels SET quantity_incoming = quantity_incoming + ?, updated_at=? WHERE location_id=? AND item_id=?")
        .run(quantity, now, destinationLocationId, itemId);
    }
    return getPurchaseOrderById(info.lastInsertRowid);
  });
}

export function updatePurchaseOrderStatus(id, status) {
  const poId = asPositiveInt(id, "id");
  const nextStatus = String(status || "");
  if (!PO_STATUSES.includes(nextStatus)) throw badRequest(`status must be one of: ${PO_STATUSES.join(", ")}`);
  const now = toISODate();
  return runTx(() => {
    const po = db.prepare("SELECT * FROM purchase_orders WHERE id = ?").get(poId);
    if (!po) throw notFound("Purchase order not found");
    const prev = po.status;
    if (prev === nextStatus) return getPurchaseOrderById(poId);
    assertTransition(prev, nextStatus, PO_TRANSITIONS, "Purchase order");

    if (nextStatus === 'received' && prev !== 'received') {
      const row = db.prepare("SELECT * FROM stock_levels WHERE location_id=? AND item_id=?").get(po.destination_location_id, po.item_id);
      if (!row) throw badRequest("Stock record missing for destination");
      db.prepare("UPDATE stock_levels SET quantity_on_hand = quantity_on_hand + ?, quantity_incoming = MAX(0, quantity_incoming - ?), updated_at=? WHERE id=?")
        .run(po.quantity, po.quantity, now, row.id);
      db.prepare(`INSERT INTO stock_movements (item_id,location_id,movement_type,quantity,reference_type,reference_id,notes,created_at)
        VALUES (?,?,?,?,?,?,?,?)`).run(po.item_id, po.destination_location_id, 'receipt', po.quantity, 'purchase_order', po.po_number, `PO received from supplier ${po.supplier_id}`, now);
    }
    if (nextStatus === 'cancelled' && prev !== 'cancelled' && prev !== 'received') {
      db.prepare("UPDATE stock_levels SET quantity_incoming = MAX(0, quantity_incoming - ?), updated_at=? WHERE location_id=? AND item_id=?")
        .run(po.quantity, now, po.destination_location_id, po.item_id);
    }
    db.prepare("UPDATE purchase_orders SET status=?, received_at=? WHERE id=?").run(nextStatus, nextStatus === 'received' ? now : po.received_at, poId);
    return getPurchaseOrderById(poId);
  });
}


export function getLocationStockSummary() {
  return db.prepare(`
    SELECT l.id, l.code, l.name, l.city, l.type,
      COALESCE(SUM(sl.quantity_on_hand),0) as units_on_hand,
      COALESCE(SUM(sl.quantity_reserved),0) as units_reserved,
      COALESCE(SUM(sl.quantity_incoming),0) as units_incoming,
      COALESCE(SUM(sl.quantity_on_hand * i.unit_cost),0) as stock_value,
      COALESCE(SUM((sl.quantity_on_hand - sl.quantity_reserved) * i.unit_cost),0) as available_value
    FROM locations l
    LEFT JOIN stock_levels sl ON sl.location_id = l.id
    LEFT JOIN items i ON i.id = sl.item_id
    WHERE l.active = 1
    GROUP BY l.id
    ORDER BY l.name
  `).all().map(r => ({...r, stock_value: round2(r.stock_value), available_value: round2(r.available_value)}));
}
