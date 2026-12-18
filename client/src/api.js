const BASE = "/api";

const USER_ID_KEY = "pacstoc.userId";
const USER_NAME_KEY = "pacstoc.userName";
const USER_ROLE_KEY = "pacstoc.userRole";

export function getStoredUser() {
  const id = localStorage.getItem(USER_ID_KEY);
  const name = localStorage.getItem(USER_NAME_KEY);
  const role = localStorage.getItem(USER_ROLE_KEY);
  if (!id && !name && !role) return { id: "local-manager", name: "Stock Manager", role: "manager", initials: "SM" };
  return {
    id: id || "local-manager",
    name: name || "Stock Manager",
    role: role || "manager",
    initials: (name || "Stock Manager").split(/\s+/).filter(Boolean).slice(0,2).map(p => p[0].toUpperCase()).join("") || "SM"
  };
}

export function setStoredUser(user) {
  if (!user) return;
  localStorage.setItem(USER_ID_KEY, String(user.id ?? ""));
  localStorage.setItem(USER_NAME_KEY, user.name || "");
  localStorage.setItem(USER_ROLE_KEY, user.role || "viewer");
  window.dispatchEvent(new CustomEvent("pacstoc:userchange", { detail: getStoredUser() }));
}

async function request(path, options = {}) {
  const user = getStoredUser();
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (user?.id) headers["x-user-id"] = String(user.id);
  if (options.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey;
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try { const body = await res.json(); msg = body.error || msg; } catch {}
    throw new Error(msg);
  }
  return res.json();
}

export const api = {
  search: (q, limit = 20) => request(`/search?q=${encodeURIComponent(q)}&limit=${limit}`),
  getOverview: (months = 3) => request(`/dashboard/overview?months=${months}`),
  getPerformance: (months = 6) => request(`/dashboard/performance?months=${months}`),
  getForecast: (params = {}) => {
    const q = new URLSearchParams();
    if (params.months) q.set("months", params.months);
    if (params.locationId) q.set("locationId", params.locationId);
    if (params.itemId) q.set("itemId", params.itemId);
    return request(`/forecast?${q.toString()}`);
  },
  getForecastByItem: (months = 3) => request(`/forecast/by-item?months=${months}`),
  getRedistributionPlan: (months = 3) => request(`/redistribution/plan?months=${months}`),
  getLocations: () => request("/locations"),
  getItems: (q = "") => request(`/items${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  getStock: (params = {}) => {
    const q = new URLSearchParams();
    if (params.locationId) q.set("locationId", params.locationId);
    if (params.itemId) q.set("itemId", params.itemId);
    if (params.q) q.set("q", params.q);
    return request(`/stock?${q.toString()}`);
  },
  getMovements: (limit = 100) => request(`/movements?limit=${limit}`),
  getJobs: () => request("/jobs"),
  getSuppliers: () => request("/suppliers"),
  getTransfers: () => request("/transfers"),
  createTransfer: (payload, options = {}) => request("/transfers", { method: "POST", body: JSON.stringify(payload), ...options }),
  updateTransferStatus: (id, status, options = {}) => request(`/transfers/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }), ...options }),
  getPurchaseOrders: () => request("/purchase-orders"),
  createPurchaseOrder: (payload, options = {}) => request("/purchase-orders", { method: "POST", body: JSON.stringify(payload), ...options }),
  updatePurchaseOrderStatus: (id, status, options = {}) => request(`/purchase-orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }), ...options }),
  getAlerts: (statusOrParams = "open") => {
    if (typeof statusOrParams === "string") return request(`/alerts?status=${encodeURIComponent(statusOrParams)}`);
    const params = statusOrParams || {};
    const q = new URLSearchParams();
    if (params.status) q.set("status", params.status);
    if (params.severity) q.set("severity", params.severity);
    if (params.q) q.set("q", params.q);
    if (params.limit != null) q.set("limit", String(params.limit));
    if (params.offset != null) q.set("offset", String(params.offset));
    const qs = q.toString();
    return request(`/alerts${qs ? `?${qs}` : ""}`);
  },
  getAlertCounts: () => request("/alerts/counts"),
  generateAlerts: (months = 3, options = {}) => request(`/alerts/generate?months=${months}`, { method: "POST", ...options }),
  getNotifications: () => request("/alerts/notifications?limit=100"),
  acknowledgeAlert: (id, options = {}) => request(`/alerts/${id}/acknowledge`, { method: "PATCH", ...options }),
  resolveAlert: (id, options = {}) => request(`/alerts/${id}/resolve`, { method: "PATCH", ...options }),
  bulkAlertAction: (ids, action, options = {}) => request("/alerts/bulk", { method: "POST", body: JSON.stringify({ ids, action }), ...options }),

  // Auth / audit
  getAuthUsers: () => request("/auth/users"),
  getMe: () => request("/auth/me"),
  login: (userId, pin) => request("/auth/login", { method: "POST", body: JSON.stringify({ userId, pin }) }),
  getAudit: (limit = 100) => request(`/audit?limit=${limit}`),

  // Intelligence
  getAging: () => request("/intelligence/aging"),
  getSupplierIntelligence: () => request("/intelligence/suppliers-intelligence"),
  getWarrantyAnalysis: () => request("/intelligence/warranty-analysis"),
  getProcurementForecast: (months=3) => request(`/intelligence/procurement-forecast?months=${months}`),
  getHeatmap: () => request("/intelligence/heatmap"),
  simulate: (payload) => request("/intelligence/simulate", { method: "POST", body: JSON.stringify(payload) }),
  getDecisionExplanation: (itemId, locationId) => request(`/intelligence/decision-explanation?itemId=${itemId}&locationId=${locationId}`),
  snapshotForecastAccuracy: () => request("/intelligence/forecast-accuracy/snapshot", { method: "POST" }),
  getForecastAccuracy: () => request("/intelligence/forecast-accuracy"),
  getSettings: () => request("/settings"),
  updateSettings: (payload, options = {}) => request("/settings", { method: "PUT", body: JSON.stringify(payload), ...options })
};
