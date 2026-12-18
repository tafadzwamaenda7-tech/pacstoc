import db from "../db/database.js";

function clean(value) {
  return String(value ?? "").trim();
}

function href(path, params) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== null && value !== undefined && value !== "") query.set(key, String(value));
  });
  const suffix = query.toString();
  return suffix ? `${path}?${suffix}` : path;
}

export function globalSearch(query, limit = 20) {
  const q = clean(query);
  const max = Math.min(40, Math.max(1, Number(limit) || 20));
  const empty = { query: q, total: 0, counts: {}, results: [] };
  if (!q) return empty;

  const like = `%${q.toLowerCase()}%`;
  const perType = Math.min(8, max);
  const results = [];

  const items = db.prepare(`
    SELECT i.id, i.sku, i.name, i.category, i.brand,
           COALESCE(SUM(s.quantity_on_hand), 0) AS units_on_hand
    FROM items i
    LEFT JOIN stock_levels s ON s.item_id = i.id
    WHERE i.active = 1 AND (
      LOWER(i.sku) LIKE ? OR LOWER(i.name) LIKE ? OR LOWER(i.category) LIKE ? OR LOWER(i.brand) LIKE ?
    )
    GROUP BY i.id
    ORDER BY CASE WHEN LOWER(i.sku) = LOWER(?) THEN 0 ELSE 1 END, i.name
    LIMIT ?
  `).all(like, like, like, like, q, perType).map((row) => ({
    id: `item-${row.id}`,
    type: "item",
    title: `${row.sku} · ${row.name}`,
    subtitle: `${row.category} · ${row.brand}`,
    meta: `${row.units_on_hand} units on hand`,
    href: href("/inventory", { q: row.sku })
  }));
  results.push(...items);

  const locations = db.prepare(`
    SELECT l.id, l.code, l.name, l.city, l.type,
           COALESCE(SUM(s.quantity_on_hand), 0) AS units_on_hand
    FROM locations l
    LEFT JOIN stock_levels s ON s.location_id = l.id
    WHERE l.active = 1 AND (
      LOWER(l.code) LIKE ? OR LOWER(l.name) LIKE ? OR LOWER(l.city) LIKE ? OR LOWER(l.type) LIKE ?
    )
    GROUP BY l.id
    ORDER BY CASE WHEN LOWER(l.code) = LOWER(?) THEN 0 ELSE 1 END, l.name
    LIMIT ?
  `).all(like, like, like, like, q, perType).map((row) => ({
    id: `location-${row.id}`,
    type: "location",
    title: row.name,
    subtitle: `${row.code} · ${row.city} · ${row.type}`,
    meta: `${row.units_on_hand} units on hand`,
    href: href("/inventory", { location: row.id })
  }));
  results.push(...locations);

  const alerts = db.prepare(`
    SELECT a.id, a.title, a.message, a.severity, a.status, a.created_at,
           i.sku, l.code AS location_code
    FROM alerts a
    LEFT JOIN items i ON i.id = a.item_id
    LEFT JOIN locations l ON l.id = a.location_id
    WHERE LOWER(a.title) LIKE ? OR LOWER(a.message) LIKE ?
       OR LOWER(COALESCE(i.sku, '')) LIKE ? OR LOWER(COALESCE(l.code, '')) LIKE ?
    ORDER BY CASE a.severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, a.created_at DESC
    LIMIT ?
  `).all(like, like, like, like, perType).map((row) => ({
    id: `alert-${row.id}`,
    type: "alert",
    title: row.title,
    subtitle: row.message,
    meta: `${row.severity} · ${row.status}${row.location_code ? ` · ${row.location_code}` : ""}`,
    href: href("/alerts", { alert: row.id })
  }));
  results.push(...alerts);

  const purchaseOrders = db.prepare(`
    SELECT po.id, po.po_number, po.status, po.quantity,
           i.name AS item_name, i.sku, s.name AS supplier_name
    FROM purchase_orders po
    LEFT JOIN items i ON i.id = po.item_id
    LEFT JOIN suppliers s ON s.id = po.supplier_id
    WHERE LOWER(po.po_number) LIKE ? OR LOWER(po.status) LIKE ?
       OR LOWER(COALESCE(i.name, '')) LIKE ? OR LOWER(COALESCE(i.sku, '')) LIKE ?
       OR LOWER(COALESCE(s.name, '')) LIKE ?
    ORDER BY po.created_at DESC
    LIMIT ?
  `).all(like, like, like, like, like, perType).map((row) => ({
    id: `po-${row.id}`,
    type: "purchase_order",
    title: row.po_number,
    subtitle: `${row.item_name || "Item"} · ${row.supplier_name || "Supplier"}`,
    meta: `${row.quantity} units · ${row.status}`,
    href: href("/procurement", { po: row.id })
  }));
  results.push(...purchaseOrders);

  const transfers = db.prepare(`
    SELECT t.id, t.transfer_number, t.quantity, t.status,
           i.name AS item_name, i.sku,
           f.code AS from_code, to_l.code AS to_code
    FROM transfers t
    LEFT JOIN items i ON i.id = t.item_id
    LEFT JOIN locations f ON f.id = t.from_location_id
    LEFT JOIN locations to_l ON to_l.id = t.to_location_id
    WHERE LOWER(t.transfer_number) LIKE ? OR LOWER(t.status) LIKE ?
       OR LOWER(COALESCE(i.name, '')) LIKE ? OR LOWER(COALESCE(i.sku, '')) LIKE ?
       OR LOWER(COALESCE(f.code, '')) LIKE ? OR LOWER(COALESCE(to_l.code, '')) LIKE ?
    ORDER BY t.created_at DESC
    LIMIT ?
  `).all(like, like, like, like, like, like, perType).map((row) => ({
    id: `transfer-${row.id}`,
    type: "transfer",
    title: row.transfer_number,
    subtitle: `${row.item_name || "Item"} · ${row.from_code || "?"} → ${row.to_code || "?"}`,
    meta: `${row.quantity} units · ${row.status}`,
    href: href("/procurement", { transfer: row.id })
  }));
  results.push(...transfers);

  const jobs = db.prepare(`
    SELECT j.id, j.job_number, j.customer_name, j.status,
           l.code AS location_code, j.equipment_brand, j.equipment_model
    FROM jobs j
    LEFT JOIN locations l ON l.id = j.location_id
    WHERE LOWER(j.job_number) LIKE ? OR LOWER(j.customer_name) LIKE ?
       OR LOWER(j.status) LIKE ? OR LOWER(COALESCE(j.equipment_brand, '')) LIKE ?
       OR LOWER(COALESCE(j.equipment_model, '')) LIKE ? OR LOWER(COALESCE(l.code, '')) LIKE ?
    ORDER BY j.opened_at DESC
    LIMIT ?
  `).all(like, like, like, like, like, like, perType).map((row) => ({
    id: `job-${row.id}`,
    type: "job",
    title: row.job_number,
    subtitle: `${row.customer_name || "Customer"} · ${[row.equipment_brand, row.equipment_model].filter(Boolean).join(" ")}`.trim(),
    meta: `${row.status}${row.location_code ? ` · ${row.location_code}` : ""}`,
    href: href("/inventory", { job: row.id })
  }));
  results.push(...jobs);

  const typeOrder = { item: 0, location: 1, alert: 2, purchase_order: 3, transfer: 4, job: 5 };
  results.sort((a, b) => {
    const byType = typeOrder[a.type] - typeOrder[b.type];
    if (byType !== 0) return byType;
    return String(a.title).localeCompare(String(b.title));
  });

  const limited = results.slice(0, max);
  const counts = limited.reduce((acc, result) => {
    acc[result.type] = (acc[result.type] || 0) + 1;
    return acc;
  }, {});

  return { query: q, total: limited.length, counts, results: limited };
}
