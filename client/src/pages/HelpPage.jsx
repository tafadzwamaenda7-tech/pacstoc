import React from "react";
import { Panel } from "../components/ui.jsx";

const shortcuts = [
  { keys: "Ctrl / Cmd + K", desc: "Open global search from anywhere" },
  { keys: "Arrow Up / Down", desc: "Move through search results" },
  { keys: "Enter", desc: "Open the selected search result" },
  { keys: "Esc", desc: "Close search, notifications, or menus" },
];

export default function HelpPage() {
  return (
    <div className="page-stack">
      <div className="grid-2">
        <Panel title="Main workflows" subtitle="The recommended order for day-to-day stock decisions.">
          <ol className="help-steps">
            <li>
              <strong>Forecast demand.</strong> Review Forecasting to see where demand is rising, what stock will be needed, and when shortages are likely to appear. Use the horizon and location filters to focus on a branch.
            </li>
            <li>
              <strong>Redistribute first.</strong> Open Redistribution to see the transfer-first plan. The engine checks safe surplus across every First Pack branch and only recommends moving stock that does not endanger the donor branch.
            </li>
            <li>
              <strong>Procure the remainder.</strong> Use Procurement to approve and track only the residual shortage after redistribution. Receiving a PO updates on-hand stock and creates a movement record.
            </li>
            <li>
              <strong>Monitor and act.</strong> Check Alerts for shortages and demand spikes. Acknowledge what you are working on and resolve once the underlying issue is covered.
            </li>
          </ol>
        </Panel>

        <Panel title="Transfer-first rule" subtitle="How the system decides before buying.">
          <ul className="rules-list">
            <li><strong>Network check:</strong> before procurement, the system looks for safe surplus at other locations.</li>
            <li><strong>Donor protection:</strong> transferable surplus = on-hand minus reserved minus protected requirement (safety/min stock plus near-term demand cover).</li>
            <li><strong>Cost-aware:</strong> transfers are preferred when they cover the need within an acceptable lead time and cost.</li>
            <li><strong>Procure only the gap:</strong> a purchase is recommended only for the shortage that remains after redistribution.</li>
            <li><strong>Auditability:</strong> approvals and status changes are recorded in the audit trail (when the backend audit endpoint is available).</li>
          </ul>
        </Panel>
      </div>

      <div className="grid-2">
        <Panel title="Keyboard shortcuts" subtitle="Faster navigation for daily use.">
          <div className="shortcut-list">
            {shortcuts.map((s) => (
              <div className="shortcut-row" key={s.keys}>
                <div className="shortcut-keys">
                  {s.keys.split(" / ").map((k) => <kbd key={k}>{k}</kbd>)}
                  {s.keys.includes("Arrow") ? null : null}
                </div>
                <div className="shortcut-desc">{s.desc}</div>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Notifications & channels" subtitle="What happens when an alert is raised.">
          <ul className="rules-list">
            <li><strong>Dashboard (immediate):</strong> open alerts appear in the bell menu and on the Alerts page for action.</li>
            <li><strong>Email (logged):</strong> email notifications are recorded in the notification log for traceability. Actual delivery depends on server configuration.</li>
            <li><strong>WhatsApp (logged):</strong> WhatsApp notifications are recorded in the notification log. Actual delivery depends on server configuration.</li>
            <li><strong>Status flow:</strong> open → acknowledged (someone is handling it) → resolved (risk addressed).</li>
          </ul>
        </Panel>
      </div>

      <Panel title="Local demo data & reset" subtitle="What to expect in this environment.">
        <div className="help-note-grid">
          <div className="help-note">
            <h4>Demo data</h4>
            <p>This workspace runs on a local dataset (seeded into the app database). Numbers, items, and locations are sample First Pack data for evaluation and are safe to explore.</p>
          </div>
          <div className="help-note">
            <h4>Resetting data</h4>
            <p>Run <code>npm run db:backup</code> first. To rebuild the demo database and alerts, stop the server and run <code>npm run db:reset -- --force</code> from the project root, then restart the server. Never run reset against shared data.</p>
          </div>
          <div className="help-note">
            <h4>Roles</h4>
            <p>Use the profile menu (top right) to switch demo users. <strong>Manager</strong> can change settings and take actions. <strong>Controller</strong> can action transfers/POs. <strong>Viewer</strong> is read-only.</p>
          </div>
        </div>
      </Panel>
    </div>
  );
}
