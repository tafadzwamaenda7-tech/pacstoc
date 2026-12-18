import db from "../db/database.js";

export function getIdempotentResponse(endpoint, key) {
  if (!key) return null;
  const row = db.prepare("SELECT response_json FROM idempotency_keys WHERE endpoint = ? AND key = ?").get(endpoint, String(key));
  if (!row) return null;
  try { return JSON.parse(row.response_json); } catch { return null; }
}

export function saveIdempotentResponse(endpoint, key, responseBody) {
  if (!key) return;
  db.prepare(`
    INSERT OR REPLACE INTO idempotency_keys (key, endpoint, response_json, created_at)
    VALUES (?, ?, ?, ?)
  `).run(String(key), endpoint, JSON.stringify(responseBody), new Date().toISOString());
}

export function withIdempotency(req, res, endpoint, handler) {
  const key = req.headers["idempotency-key"];
  const idemKey = typeof key === "string" && key.trim() ? key.trim().slice(0, 200) : null;
  if (idemKey) {
    const existing = getIdempotentResponse(endpoint, idemKey);
    if (existing) {
      if (existing.__status && existing.__body) {
        return res.status(existing.__status).json(existing.__body);
      }
      return res.status(200).json(existing);
    }
  }

  // capture json body/status for replay
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    try {
      const status = res.statusCode || 200;
      // Only replay successful responses. A failed attempt should not poison the key.
      if (idemKey && status < 400) saveIdempotentResponse(endpoint, idemKey, { __status: status, __body: body });
    } catch (e) {
      // don't break the response on idempotency persistence failure
      console.error("idempotency save failed", e.message);
    }
    return originalJson(body);
  };

  return handler();
}
