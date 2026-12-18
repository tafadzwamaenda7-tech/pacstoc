# First Pack Services — Stock Intelligence

Demand forecasting and inventory redistribution app for First Pack Services. Built with React + Vite (client), Express + Node's built-in `node:sqlite` (server), and a versioned SQLite schema.

## Features

- **Overview** — KPIs, alerts, and recent activity.
- **Forecasting** — 30/60/90-day demand horizons and predicted shortage dates.
- **Redistribution** — transfer-first recommendations with donor stock protection.
- **Procurement** — purchase orders only where the network cannot cover demand.
- **Inventory** — stock positions, movements, and job pipelines.
- **Reports / Intelligence** — aging, supplier intelligence, warranty analysis, heatmap, forecast accuracy.
- **Alerts** — filters, search, pagination, bulk acknowledge/resolve, notification channels.
- **Settings & Help** — planning rules, audit trail, workflows, shortcuts.
- **Roles** — Manager, Controller, Viewer with server-side permission checks and an audit log.

## Local development

Requires **Node 24+** (`node:sqlite` is built in).

```bash
npm install
npm run install:all
npm run dev
```

- UI: http://localhost:5173
- API: http://localhost:4000

The SQLite database lives at `server/data/pacstoc.db` and is seeded on first run. Existing data is never overwritten.

### Demo identities

Use the profile menu (top-right) to switch users. No password screen is required locally.

| Name | Role | PIN |
| --- | --- | --- |
| Amina Ndlovu | Manager | 1234 |
| Tawanda Moyo | Controller | 2345 |
| Rudo Chikore | Viewer | 3456 |

### Useful scripts

```bash
npm run build          # production client build
npm run server:test    # server test suite
npm run db:backup      # back up the SQLite database
npm run db:reset       # reset database (requires --force in the server script)
```

## Deploy to Vercel (demo mode)

This repository uses Vercel **Services**: one project with two independently built services.

- `client` (`client/`, Vite) serves the SPA.
- `server` (`server/`, Express) serves all `/api/*` routes as a Vercel Function.
- Top-level rewrites send `/api/*` to `server` and everything else to `client`.
- The browser calls relative `/api/*` URLs on the same domain, so no service-to-service binding is needed.
- Node 24 is pinned via `engines.node` in `package.json` files so `node:sqlite` is available.

### ⚠️ Important: data is ephemeral

Vercel Functions have a read-only application filesystem. The app therefore stores SQLite in `/tmp`, which is writable but **not persistent**. On every cold start the database is created, migrated, seeded with demo data, and initial alerts are generated. Any changes made by visitors (acknowledged alerts, new POs, etc.) will be lost when the function instance restarts.

This is intentional for **demo-only** hosting — suitable for sharing a click-through preview. It is **not** suitable for real operational data. For persistent data, use a hosted database (for example Turso/libSQL) or a Node host with a persistent disk (Railway, Render, Fly.io).

### Steps

1. Create a GitHub repository (empty, no README) from https://github.com/new.
2. Push this project (see commands below).
3. In Vercel, choose **Add New → Project**, import the repository, and set Root Directory to the repository root (`.`). Vercel should detect the `services` block in `vercel.json` automatically — no build commands or output directories need to be configured manually.
4. Add no environment variables for the demo. Optionally set `CORS_ORIGIN` if you serve the frontend from a different domain.
5. Deploy, then open the provided URL. Check `<your-url>/api/health` — it should return JSON with `"ok": true`.

## Pushing to a new GitHub repository

After creating an empty repository on GitHub, run from this folder:

```bash
git remote add origin https://github.com/<your-username>/<your-repo>.git
git branch -M main
git push -u origin main
```

If you prefer SSH, use `git@github.com:<your-username>/<your-repo>.git` instead.

Never commit `.env` files or `*.db` files — `.gitignore` already excludes them.

## Environment variables (optional)

Copy `.env.example` to `.env` for local overrides:

- `PORT` — API port (default 4000).
- `DB_PATH` — absolute or relative SQLite path (on Vercel, leave unset to use `/tmp`).
- `CORS_ORIGIN` — allowed origin when frontend and backend are on different domains.
- `CURRENCY`, `TIMEZONE` — display settings.
- Notification recipient settings — used by the logged/queued email and WhatsApp integrations.

Email and WhatsApp are integration stubs: messages are logged and queued, not delivered by a provider.
