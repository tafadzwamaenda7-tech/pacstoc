import React, { useEffect, useState } from "react";
import { Panel, LoadingState, ErrorState, EmptyState } from "../components/ui.jsx";
import { api } from "../api.js";
import { useRole } from "../hooks/useRole.js";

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

export default function SettingsPage() {
  const [settings, setSettings] = useState(null);
  const [msg, setMsg] = useState(null);
  const [loading, setLoading] = useState(true);
  const [audit, setAudit] = useState([]);
  const [auditError, setAuditError] = useState(null);
  const { canAdmin, isViewer, role } = useRole();

  useEffect(()=>{ api.getSettings().then(setSettings).catch(e=>setMsg({type:'error',text:e.message})).finally(()=>setLoading(false)); },[]);
  useEffect(() => {
    (async () => {
      try { const rows = await api.getAudit(20); setAudit(Array.isArray(rows) ? rows : []); }
      catch (e) { setAuditError(e.message || "Audit trail unavailable"); }
    })();
  }, []);

  async function save(e){
    e.preventDefault();
    setMsg(null);
    if (!canAdmin) { setMsg({ type: "error", text: "Only a manager can change planning settings." }); return; }
    try { const saved = await api.updateSettings(settings); setSettings(saved); setMsg({type:'success',text:'Settings saved.'}); }
    catch(err){ setMsg({type:'error',text:err.message}); }
  }
  if (loading) return <LoadingState label="Loading settings..." />;
  if (!settings) return <ErrorState message={msg?.text||'Failed to load settings'} />;
  const set = (k,v) => setSettings(s=>({...s,[k]:v}));
  const disabled = !canAdmin;
  return (
    <div className="page-stack">
      {msg && <div className={`notice notice-${msg.type}`}>{msg.text}</div>}
      {disabled && <div className="notice notice-info"><span>Read-only: planning settings can only be changed by a manager. You are signed in as <strong>{role}</strong>.</span></div>}
      <Panel title="Planning rules" subtitle="These values control how forecasting and redistribution recommendations are calculated.">
        <form onSubmit={save} className="settings-form">
          <div className="grid-2">
            <label className="field"><span>Recent 3-month weight</span><input type="number" step="0.05" min="0" max="1" value={settings.weight_recent_3m} onChange={e=>set('weight_recent_3m', Number(e.target.value))} disabled={disabled} /><small>Weight applied to the most recent 3 months.</small></label>
            <label className="field"><span>Middle 3-month weight</span><input type="number" step="0.05" min="0" max="1" value={settings.weight_mid_3m} onChange={e=>set('weight_mid_3m', Number(e.target.value))} disabled={disabled} /><small>Weight applied to months 4-6.</small></label>
            <label className="field"><span>Older 6-month weight</span><input type="number" step="0.05" min="0" max="1" value={settings.weight_old_6m} onChange={e=>set('weight_old_6m', Number(e.target.value))} disabled={disabled} /><small>Weight applied to months 7-12.</small></label>
            <label className="field"><span>Approval threshold (units)</span><input type="number" min="1" value={settings.approval_threshold_qty} onChange={e=>set('approval_threshold_qty', Number(e.target.value))} disabled={disabled} /><small>Transfers/POs above this quantity should require manager review.</small></label>
            <label className="field"><span>Emergency days of cover</span><input type="number" min="1" value={settings.emergency_days_cover} onChange={e=>set('emergency_days_cover', Number(e.target.value))} disabled={disabled} /><small>Below this cover level, raise emergency alerts.</small></label>
            <label className="field"><span>Default planning horizon (days)</span><input type="number" min="7" value={settings.default_horizon_days} onChange={e=>set('default_horizon_days', Number(e.target.value))} disabled={disabled} /><small>Default horizon used by planning screens.</small></label>
          </div>
          <div style={{marginTop:16, display:'flex', gap:12, alignItems:'center'}}>
            <button className="btn" type="submit" disabled={disabled} title={disabled ? "Manager role required to save settings" : "Save planning settings"}>Save settings</button>
            {disabled ? <span className="muted">Manager role required.</span> : null}
          </div>
        </form>
      </Panel>
      <Panel title="Decision rules" subtitle="The operating logic used across the platform.">
        <ul className="rules-list">
          <li><strong>Forecasting:</strong> uses 3/6/12-month issue history, weighted baseline, trend, seasonality, and open job pipeline demand (30/60/90 days).</li>
          <li><strong>Redistribution first:</strong> before procurement, the system checks all locations for safe surplus.</li>
          <li><strong>Donor protection:</strong> transferable surplus = on-hand - reserved - protected requirement (safety/min stock + near-term demand cover).</li>
          <li><strong>Procurement fallback:</strong> only the residual shortage after redistribution is recommended for purchase.</li>
          <li><strong>Audit trail:</strong> transfers and PO receipts update stock levels and create movement records.</li>
          <li><strong>Notifications:</strong> alerts are created in-dashboard and logged for email/WhatsApp integration.</li>
        </ul>
      </Panel>

      <Panel title="Audit trail" subtitle="Recent changes and actions recorded by the system.">
        {auditError && audit.length === 0 ? (
          <div className="muted">Audit trail is not available from the backend yet ({auditError}).</div>
        ) : audit.length === 0 ? (
          <EmptyState title="No audit entries" message="Actions such as approvals, status changes, and setting updates will appear here." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Entity</th><th>Detail</th></tr></thead>
              <tbody>
                {audit.map((ev) => (
                  <tr key={ev.id || `${ev.created_at}-${ev.action}-${ev.entity_id}`}>
                    <td className="muted">{formatAuditTime(ev.created_at)}</td>
                    <td>{ev.actor_name || "System"}</td>
                    <td>{String(ev.action || "").replace(/_/g, " ")}</td>
                    <td className="muted">{ev.entity_type}{ev.entity_id ? ` #${ev.entity_id}` : ""}</td>
                    <td className="muted">{formatAuditDetail(ev.detail) || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
