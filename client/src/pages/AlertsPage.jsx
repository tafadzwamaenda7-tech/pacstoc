import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Panel, StatusBadge, LoadingState, ErrorState, EmptyState, MetricCard } from "../components/ui.jsx";
import { formatDate, statusTone } from "../utils.js";
import { api } from "../api.js";
import { useRole } from "../hooks/useRole.js";

const PAGE_SIZE = 25;

function formatAuditTime(value) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

function formatAuditDetail(detail) {
  if (detail == null) return "";
  if (typeof detail === "string") return detail;
  try { return JSON.stringify(detail); } catch { return String(detail); }
}

export default function AlertsPage({ alerts, notifications, loading, error, onRetry, onActionDone }) {
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const [statusFilter, setStatusFilter] = useState("open");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState([]);
  const [counts, setCounts] = useState(null);
  const [localAlerts, setLocalAlerts] = useState(null);
  const [listLoading, setListLoading] = useState(false);
  const [audit, setAudit] = useState([]);
  const [auditError, setAuditError] = useState(null);
  const [focusPool, setFocusPool] = useState(null);
  const listRequestRef = useRef(0);
  const [searchParams] = useSearchParams();
  const focusAlertId = Number(searchParams.get("alert")) || null;
  const { isViewer } = useRole();

  const viewerTitle = "View-only role: switch to a manager or controller to take this action.";

  // Focused alert from URL: show all
  useEffect(() => {
    if (!focusAlertId) return;
    setStatusFilter("all");
    setSeverityFilter("all");
  }, [focusAlertId]);

  // Deep-linked alert: load the full queue once so the focused row can be paged into view.
  useEffect(() => {
    if (!focusAlertId) { setFocusPool(null); return undefined; }
    let active = true;
    (async () => {
      try {
        const res = await api.getAlerts({ status: "all", severity: "all", limit: 500, offset: 0 });
        const list = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
        if (!active) return;
        const index = list.findIndex((a) => Number(a.id) === focusAlertId);
        const targetPage = index >= 0 ? Math.floor(index / PAGE_SIZE) + 1 : 1;
        listRequestRef.current += 1;
        setFocusPool(list);
        setLocalAlerts(list.slice((targetPage - 1) * PAGE_SIZE, targetPage * PAGE_SIZE));
        setPage(targetPage);
      } catch {
        if (active) setFocusPool(null);
      }
    })();
    return () => { active = false; };
  }, [focusAlertId]);

  // Load counts (graceful fallback)
  async function loadCounts() {
    try {
      const c = await api.getAlertCounts();
      setCounts(c);
    } catch {
      setCounts(null); // derive from list
    }
  }

  async function loadAudit() {
    try {
      const rows = await api.getAudit(8);
      setAudit(Array.isArray(rows) ? rows : []);
      setAuditError(null);
    } catch (e) {
      setAudit([]);
      setAuditError(e.message || "Audit trail unavailable");
    }
  }

  // Server-side fetch when filters/search/pagination used (falls back to prop alerts)
  async function loadList({ nextPage = page, nextStatus = statusFilter, nextSeverity = severityFilter, nextQ = q } = {}) {
    const requestId = ++listRequestRef.current;
    setListLoading(true);
    const useFocusPool = focusAlertId && focusPool && nextStatus === "all" && nextSeverity === "all" && !String(nextQ || "").trim();
    if (useFocusPool) {
      const start = (nextPage - 1) * PAGE_SIZE;
      setLocalAlerts(focusPool.slice(start, start + PAGE_SIZE));
      setListLoading(false);
      return;
    }
    try {
      const offset = (nextPage - 1) * PAGE_SIZE;
      const res = await api.getAlerts({ status: nextStatus, severity: nextSeverity, q: nextQ, limit: PAGE_SIZE, offset });
      if (requestId !== listRequestRef.current) return;
      if (Array.isArray(res)) {
        setLocalAlerts(res);
      } else if (res && Array.isArray(res.items)) {
        setLocalAlerts(res.items);
      } else {
        // unknown shape, fall back to prop
        setLocalAlerts(null);
      }
    } catch {
      // graceful fallback: use prop data (client-side filter)
      if (requestId === listRequestRef.current) setLocalAlerts(null);
    } finally {
      if (requestId === listRequestRef.current) setListLoading(false);
    }
  }

  useEffect(() => { loadCounts(); loadAudit(); }, []);
  useEffect(() => { loadList({ nextPage: 1, nextStatus: statusFilter, nextSeverity: severityFilter, nextQ: q }); setPage(1); /* eslint-disable-next-line */ }, [statusFilter, severityFilter, q]);
  useEffect(() => { loadList({ nextPage: page }); /* eslint-disable-next-line */ }, [page]);

  // refresh when parent reloads alerts
  useEffect(() => { if (alerts) { /* keep local list in sync when server not used */ } }, [alerts]);

  // derive source list (prefer server-filtered, else prop with client-side filter)
  const source = useMemo(() => {
    const base = localAlerts !== null ? localAlerts : (alerts || []);
    if (localAlerts !== null) return base; // already server-filtered
    const ql = q.trim().toLowerCase();
    return base.filter((a) => {
      if (statusFilter !== "all" && a.status !== statusFilter) return false;
      if (severityFilter !== "all" && a.severity !== severityFilter) return false;
      if (ql) {
        const hay = `${a.title || ""} ${a.message || ""} ${a.item_name || ""} ${a.sku || ""} ${a.location_name || ""} ${a.type || ""}`.toLowerCase();
        if (!hay.includes(ql)) return false;
      }
      return true;
    });
  }, [localAlerts, alerts, statusFilter, severityFilter, q]);

  // client-side pagination when using fallback (prop) list
  const usingServerPaging = localAlerts !== null;
  const usingFocusPool = Boolean(focusAlertId && focusPool && statusFilter === "all" && severityFilter === "all" && !q.trim());
  const total = usingServerPaging ? (usingFocusPool ? focusPool.length : null) : source.length;
  const pageCount = total == null ? null : Math.max(1, Math.ceil(total / PAGE_SIZE));
  const canNext = total == null ? source.length === PAGE_SIZE : page * PAGE_SIZE < total;
  const canPrev = page > 1;
  const paged = useMemo(() => {
    if (usingServerPaging) return source;
    const start = (page - 1) * PAGE_SIZE;
    return source.slice(start, start + PAGE_SIZE);
  }, [source, page, usingServerPaging]);

  useEffect(() => {
    if (!focusAlertId || !paged) return;
    const el = document.getElementById(`alert-${focusAlertId}`);
    if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [focusAlertId, paged]);

  // keep selection to visible ids
  useEffect(() => {
    const visible = new Set(paged.map((a) => a.id));
    setSelected((s) => s.filter((id) => visible.has(id)));
  }, [paged]);

  const allVisibleSelected = paged.length > 0 && paged.every((a) => selected.includes(a.id));
  function toggleAll() {
    if (allVisibleSelected) setSelected([]);
    else setSelected(paged.map((a) => a.id));
  }
  function toggleOne(id) {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  }

  const derivedCounts = useMemo(() => {
    const base = alerts || [];
    return {
      open: base.filter((a) => a.status === "open").length,
      critical: base.filter((a) => a.severity === "critical" && a.status === "open").length,
      warning: base.filter((a) => a.severity === "warning" && a.status === "open").length,
      info: base.filter((a) => a.severity === "info" && a.status === "open").length,
      total: base.length,
    };
  }, [alerts]);
  const c = counts || derivedCounts;

  async function refreshAll() {
    await loadCounts();
    await loadList({ nextPage: page });
    await loadAudit();
    onActionDone(statusFilter);
  }

  async function generate() {
    if (isViewer) return;
    setBusy("generate");
    setMsg(null);
    try {
      const res = await api.generateAlerts(3);
      setMsg({ type: "success", text: `Alert run completed. ${res.created} new alert(s) created.` });
      await refreshAll();
    } catch (e) {
      setMsg({ type: "error", text: e.message });
    } finally {
      setBusy(null);
    }
  }

  async function ack(id) {
    if (isViewer) return;
    setBusy(`ack-${id}`);
    try { await api.acknowledgeAlert(id); await refreshAll(); } catch (e) { setMsg({ type: "error", text: e.message }); }
    finally { setBusy(null); }
  }
  async function resolve(id) {
    if (isViewer) return;
    setBusy(`res-${id}`);
    try { await api.resolveAlert(id); await refreshAll(); } catch (e) { setMsg({ type: "error", text: e.message }); }
    finally { setBusy(null); }
  }

  async function bulk(action) {
    if (isViewer || selected.length === 0) return;
    setBusy(`bulk-${action}`);
    setMsg(null);
    try {
      if (api.bulkAlertAction) {
        await api.bulkAlertAction(selected, action);
      } else {
        // fallback: one by one
        for (const id of selected) {
          if (action === "acknowledge") await api.acknowledgeAlert(id);
          else await api.resolveAlert(id);
        }
      }
      setMsg({ type: "success", text: `${selected.length} alert(s) ${action === "acknowledge" ? "acknowledged" : "resolved"}.` });
      setSelected([]);
      await refreshAll();
    } catch (e) {
      setMsg({ type: "error", text: e.message || "Bulk action failed" });
    } finally {
      setBusy(null);
    }
  }

  if (loading && !alerts) return <LoadingState label="Loading alerts..." />;
  if (error && !alerts) return <ErrorState message={error} onRetry={onRetry} />;

  return (
    <div className="page-stack">
      {msg && <div className={`notice notice-${msg.type}`}><span>{msg.text}</span><button className="notice-dismiss" onClick={()=>setMsg(null)}>Dismiss</button></div>}

      <div className="metrics-grid metrics-grid-4">
        <MetricCard label="Open alerts" value={c.open ?? 0} meta="Currently needing attention" tone={(c.open ?? 0) > 0 ? "warn" : "default"} />
        <MetricCard label="Critical" value={c.critical ?? 0} meta="Immediate attention required" tone={(c.critical ?? 0) > 0 ? "danger" : "default"} />
        <MetricCard label="Warnings" value={c.warning ?? 0} meta="Planning action recommended" tone={(c.warning ?? 0) > 0 ? "warn" : "default"} />
        <MetricCard label="Info" value={c.info ?? 0} meta="Monitoring signals" />
      </div>

      <Panel
        title="Alert queue"
        subtitle="Shortages, demand spikes, and planning actions generated from the latest forecast."
        action={
          <div className="filters">
            <label className="filter">
              <span>Status</span>
              <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
                <option value="open">Open</option>
                <option value="acknowledged">Acknowledged</option>
                <option value="resolved">Resolved</option>
                <option value="all">All</option>
              </select>
            </label>
            <label className="filter">
              <span>Severity</span>
              <select value={severityFilter} onChange={(e) => { setSeverityFilter(e.target.value); setPage(1); }}>
                <option value="all">All severities</option>
                <option value="critical">Critical</option>
                <option value="warning">Warning</option>
                <option value="info">Info</option>
              </select>
            </label>
            <label className="filter filter-grow">
              <span>Search</span>
              <input type="search" placeholder="Item, SKU, location, message..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
            </label>
            <button className="btn" onClick={generate} disabled={busy === "generate" || isViewer} title={isViewer ? viewerTitle : "Evaluate current stock risks"}>{busy === "generate" ? "Generating..." : "Generate alerts"}</button>
          </div>
        }
      >
        <div className="bulk-bar">
          <div className="bulk-left">
            <label className="bulk-check">
              <input type="checkbox" checked={allVisibleSelected} onChange={toggleAll} aria-label="Select all visible alerts" />
              <span>{selected.length > 0 ? `${selected.length} selected` : "Select"}</span>
            </label>
            <button className="btn btn-small btn-secondary" disabled={isViewer || selected.length === 0 || busy === "bulk-acknowledge"} onClick={() => bulk("acknowledge")} title={isViewer ? viewerTitle : "Acknowledge selected alerts"}>{busy === "bulk-acknowledge" ? "Working..." : "Acknowledge selected"}</button>
            <button className="btn btn-small btn-ghost" disabled={isViewer || selected.length === 0 || busy === "bulk-resolve"} onClick={() => bulk("resolve")} title={isViewer ? viewerTitle : "Resolve selected alerts"}>{busy === "bulk-resolve" ? "Working..." : "Resolve selected"}</button>
          </div>
          <div className="bulk-right muted">
            {listLoading ? "Updating..." : `${paged.length} shown${total != null ? ` of ${total}` : ""}`}
          </div>
        </div>

        {paged.length === 0 ? (
          <EmptyState title="No alerts" message="No alerts match the current filters. Try broadening filters or run 'Generate alerts'." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th className="check-col"><span className="sr-only">Select</span></th>
                  <th>Severity</th>
                  <th>Type</th>
                  <th>Alert</th>
                  <th>Location</th>
                  <th>Item</th>
                  <th>Channels</th>
                  <th>Created</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {paged.map((a) => (
                  <tr id={`alert-${a.id}`} key={a.id} className={focusAlertId === a.id ? "row-selected" : ""}>
                    <td className="check-col">
                      <input type="checkbox" checked={selected.includes(a.id)} onChange={() => toggleOne(a.id)} aria-label={`Select alert ${a.title || a.id}`} />
                    </td>
                    <td><StatusBadge tone={statusTone(a.severity)}>{a.severity}</StatusBadge></td>
                    <td className="muted">{String(a.type || "").replace(/_/g, " ")}</td>
                    <td>
                      <div className="cell-primary">{a.title}</div>
                      <div className="cell-secondary alert-message">{a.message}</div>
                    </td>
                    <td>{a.location_name || "-"}</td>
                    <td>{a.sku || "-"}</td>
                    <td>
                      <div className="channel-list">
                        {a.channel_dashboard ? <span className="channel-pill">Dashboard</span> : null}
                        {a.channel_email ? <span className="channel-pill">Email</span> : null}
                        {a.channel_whatsapp ? <span className="channel-pill">WhatsApp</span> : null}
                      </div>
                    </td>
                    <td>{formatDate(a.created_at)}</td>
                    <td><StatusBadge tone={statusTone(a.status)}>{a.status}</StatusBadge></td>
                    <td>
                      <div className="action-row">
                        {a.status === "open" && <button className="btn btn-small btn-secondary" disabled={isViewer || busy===`ack-${a.id}`} onClick={() => ack(a.id)} title={isViewer ? viewerTitle : "Acknowledge alert"}>Acknowledge</button>}
                        {a.status !== "resolved" && <button className="btn btn-small btn-ghost" disabled={isViewer || busy===`res-${a.id}`} onClick={() => resolve(a.id)} title={isViewer ? viewerTitle : "Resolve alert"}>Resolve</button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="pagination-bar">
          <div className="muted">Page {page}{pageCount != null ? ` of ${pageCount}` : ""}</div>
          <div className="pagination-actions">
            <button className="btn btn-small btn-ghost" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={!canPrev}>Previous</button>
            <button className="btn btn-small btn-ghost" onClick={() => setPage((p) => p + 1)} disabled={!canNext}>Next</button>
          </div>
        </div>
      </Panel>

      <div className="grid-2">
        <Panel title="Notification log" subtitle="Dashboard, email, and WhatsApp notifications recorded for alert events.">
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Time</th><th>Channel</th><th>Recipient</th><th>Alert</th><th>Status</th></tr></thead>
              <tbody>
                {(notifications || []).slice(0, 20).map((n) => (
                  <tr key={n.id}>
                    <td className="muted">{formatDate(n.created_at)}</td>
                    <td><StatusBadge tone={n.channel === 'whatsapp' ? 'good' : n.channel === 'email' ? 'accent' : 'neutral'}>{n.channel}</StatusBadge></td>
                    <td>{n.recipient}</td>
                    <td><div className="cell-primary">{n.alert_title || '-'}</div><div className="cell-secondary">{n.alert_type || ''}</div></td>
                    <td><StatusBadge tone={statusTone(n.status)}>{n.status}</StatusBadge></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {(!notifications || notifications.length === 0) && <EmptyState title="No notifications" message="Notification entries will appear here when alerts are generated." />}
          </div>
        </Panel>

        <Panel title="Recent audit activity" subtitle="Who did what, and when.">
          {auditError && audit.length === 0 ? (
            <div className="muted" style={{ padding: "8px 0" }}>Audit trail is not available from the backend yet ({auditError}). Actions will appear here once enabled.</div>
          ) : audit.length === 0 ? (
            <EmptyState title="No audit entries" message="Recent actions will appear here as the team works." />
          ) : (
            <ul className="audit-list">
              {audit.map((ev) => (
                <li className="audit-item" key={ev.id || `${ev.created_at}-${ev.action}-${ev.entity_id}`}>
                  <div className="audit-dot" aria-hidden="true" />
                  <div className="audit-main">
                    <div className="audit-title">
                      <strong>{ev.actor_name || "System"}</strong>
                      <span className="audit-action">{String(ev.action || "").replace(/_/g, " ")}</span>
                      <span className="audit-entity">{ev.entity_type}{ev.entity_id ? ` #${ev.entity_id}` : ""}</span>
                    </div>
                    {ev.detail ? <div className="audit-detail">{formatAuditDetail(ev.detail)}</div> : null}
                  </div>
                  <div className="audit-time">{formatAuditTime(ev.created_at)}</div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
