import crypto from "node:crypto";

export function requestId(req, _res, next) {
  const incoming = req.headers["x-request-id"];
  req.requestId = typeof incoming === "string" && incoming.trim()
    ? incoming.trim().slice(0, 100)
    : (crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(8).toString("hex"));
  next();
}

export function requestLogger(req, res, next) {
  const start = Date.now();
  res.setHeader("x-request-id", req.requestId || "");
  res.on("finish", () => {
    const ms = Date.now() - start;
    const line = `[${new Date().toISOString()}] ${req.method} ${req.originalUrl} ${res.statusCode} ${ms}ms reqId=${req.requestId || "-"}`;
    if (res.statusCode >= 500) console.error(line);
    else console.log(line);
  });
  next();
}

export function createRateLimiter({ windowMs = 60_000, max = 60, key = (req) => req.ip || "global" } = {}) {
  const buckets = new Map();
  return function rateLimit(req, res, next) {
    const now = Date.now();
    const k = key(req);
    let bucket = buckets.get(k);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(k, bucket);
    }
    bucket.count += 1;
    const remaining = Math.max(0, max - bucket.count);
    res.setHeader("x-ratelimit-limit", String(max));
    res.setHeader("x-ratelimit-remaining", String(remaining));
    res.setHeader("x-ratelimit-reset", String(Math.ceil(bucket.resetAt / 1000)));
    if (bucket.count > max) {
      return res.status(429).json({ error: "Too many requests. Please try again shortly.", requestId: req.requestId });
    }
    // opportunistic cleanup
    if (buckets.size > 500) {
      for (const [bk, bv] of buckets) if (bv.resetAt <= now) buckets.delete(bk);
    }
    next();
  };
}
