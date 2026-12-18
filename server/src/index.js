import express from "express";
import cors from "cors";
import crypto from "node:crypto";
import db, { migrate, getDbPath } from "./db/database.js";
import { seed } from "./db/seed.js";
import dashboardRouter from "./routes/dashboard.js";
import forecastRouter from "./routes/forecast.js";
import redistributionRouter from "./routes/redistribution.js";
import inventoryRouter from "./routes/inventory.js";
import alertsRouter from "./routes/alerts.js";
import settingsRouter from "./routes/settings.js";
import intelligenceRouter from "./routes/intelligence.js";
import authRouter from "./routes/auth.js";
import auditRouter from "./routes/audit.js";
import { generateAlerts } from "./services/alerts.js";
import { loadEnv, config } from "./config.js";
import { requestId, requestLogger, createRateLimiter } from "./middleware/request.js";
import { attachActor } from "./services/auth.js";

loadEnv();

const app = express();
const PORT = config.port;

const corsOrigin = config.corsOrigin;
app.use(cors(corsOrigin ? { origin: corsOrigin } : undefined));
app.use(express.json());
app.use(requestId);
app.use(requestLogger);
app.use(attachActor);

migrate();
const seedResult = seed();
if (seedResult.seeded) {
  console.log(`[seed] ${seedResult.message}`);
} else {
  console.log(`[seed] ${seedResult.message}`);
}

const alertCount = db.prepare("SELECT COUNT(*) as c FROM alerts").get().c;
if (alertCount === 0) {
  const generated = generateAlerts({ months: 3 });
  console.log(`[alerts] generated ${generated.created} initial alert(s)`);
}

app.get("/api/health", (_req, res) => {
  const counts = {
    locations: db.prepare("SELECT COUNT(*) as c FROM locations").get().c,
    items: db.prepare("SELECT COUNT(*) as c FROM items").get().c,
    movements: db.prepare("SELECT COUNT(*) as c FROM stock_movements").get().c,
    jobs: db.prepare("SELECT COUNT(*) as c FROM jobs").get().c,
    users: db.prepare("SELECT COUNT(*) as c FROM users").get().c
  };
  res.json({ ok: true, service: "First Pack Stock Intelligence API", dbPath: getDbPath(), ...counts });
});

const searchLimiter = createRateLimiter({ windowMs: 60_000, max: 60, key: (req) => `search:${req.ip || "global"}` });
const alertsGenerateLimiter = createRateLimiter({ windowMs: 60_000, max: 60, key: (req) => `alerts-generate:${req.ip || "global"}` });

// Rate-limited endpoints (mounted before routers)
app.use("/api/search", searchLimiter);
app.use("/api/alerts/generate", alertsGenerateLimiter);

app.use("/api/dashboard", dashboardRouter);
app.use("/api/forecast", forecastRouter);
app.use("/api/redistribution", redistributionRouter);
app.use("/api", inventoryRouter);
app.use("/api/alerts", alertsRouter);
app.use("/api/intelligence", intelligenceRouter);
app.use("/api/settings", settingsRouter);
app.use("/api/auth", authRouter);
app.use("/api/audit", auditRouter);

app.use((err, req, res, _next) => {
  const status = err.status && Number.isInteger(err.status) ? err.status : 500;
  const errorId = req.requestId || (crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(8).toString("hex"));
  if (status >= 500) {
    console.error(`[error:${errorId}]`, err);
  }
  const payload = {
    error: status >= 500 ? "Internal server error" : (err.message || "Request failed")
  };
  if (status >= 500) {
    payload.errorId = errorId;
    if (process.env.NODE_ENV !== "production" && err.message) payload.detail = err.message;
  }
  res.status(status).json(payload);
});

// Vercel imports this app as a Function via api/index.js — no listener needed there.
export default app;

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`First Pack Stock Intelligence API running on http://localhost:${PORT}`);
  });
}
