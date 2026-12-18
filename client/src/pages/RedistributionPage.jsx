import React, { useState } from "react";
import { Panel, StatusBadge, LoadingState, ErrorState, EmptyState, MetricCard } from "../components/ui.jsx";
import { formatCurrency, formatNumber, statusTone, relativeRiskLabel } from "../utils.js";
import { api } from "../api.js";
import { useRole } from "../hooks/useRole.js";

function TransferRow({ t, onCreate, busy, disabled, disabledTitle }) {
  return (
    <tr>
      <td>
        <div className="cell-primary">{t.fromLocationName}</div>
        <div className="cell-secondary">{t.fromLocationCode}</div>
      </td>
      <td>
        <div className="cell-primary">{t.toLocationName}</div>
        <div className="cell-secondary">{t.toLocationCode}</div>
      </td>
      <td>
        <div className="cell-primary">{t.itemName}</div>
        <div className="cell-secondary">{t.sku}</div>
      </td>
      <td className="num">{t.quantity}</td>
      <td className="num">{formatCurrency(t.estimatedTransferCost)}</td>
      <td className="num">{t.estimatedLeadDays} day(s)</td>
      <td className="muted">{t.reason}</td>
      <td>
        <button className="btn btn-small" disabled={busy || disabled} title={disabled ? disabledTitle : "Create this transfer"} onClick={() => onCreate(t)}>Create transfer</button>
      </td>
    </tr>
  );
}

function BranchComparison({ recs }) {
  const byLocation = new Map();
  recs.forEach((r) => {
    const key = r.locationId || r.locationName;
    if (!byLocation.has(key)) byLocation.set(key, { name: r.locationName, need: 0, transfer: 0, procure: 0 });
    const e = byLocation.get(key);
    e.need += Number(r.shortage) || 0;
    (r.transfers || []).forEach(t => { if (t.toLocationId === key || t.toLocationId === r.locationId) e.transfer += Number(t.quantity) || 0; });
    if (r.procurement) e.procure += Number(r.procurement.quantity) || 0;
  });
  const rows = [...byLocation.values()].slice(0, 6);
  if (!rows.length) return <EmptyState title="No branch comparison" message="No shortage lines require comparison." />;
  const max = Math.max(...rows.map(r => r.need + r.transfer + r.procure), 1);
  return (
    <div className="branch-compare">
      {rows.map((r) => (
        <div className="branch-row" key={r.name}>
          <div className="branch-name" title={r.name}>{r.name}</div>
          <div className="branch-bars">
            <div className="branch-bar-track"><div className="branch-bar branch-bar-need" style={{ width: `${(r.need / max) * 100}%` }} title={`Shortage ${r.need}`} /></div>
            <div className="branch-bar-track"><div className="branch-bar branch-bar-transfer" style={{ width: `${(r.transfer / max) * 100}%` }} title={`Transfer cover ${r.transfer}`} /></div>
            <div className="branch-bar-track"><div className="branch-bar branch-bar-procure" style={{ width: `${(r.procure / max) * 100}%` }} title={`Procure ${r.procure}`} /></div>
          </div>
          <div className="branch-total">{r.need}</div>
        </div>
      ))}
      <div className="branch-legend">
        <span><i className="branch-key branch-bar-need" /> Shortage</span>
        <span><i className="branch-key branch-bar-transfer" /> Transfer cover</span>
        <span><i className="branch-key branch-bar-procure" /> Procure</span>
      </div>
    </div>
  );
}

export default function RedistributionPage({ data, loading, error, onRetry, onActionDone }) {
  const [busyKey, setBusyKey] = useState(null);
  const [message, setMessage] = useState(null);
  const { isViewer } = useRole();
  const viewerTitle = "View-only role: switch to a manager or controller to take this action.";

  async function handleCreateTransfer(t) {
    if (isViewer) return;
    const key = `${t.sku}-${t.fromLocationId}-${t.toLocationId}`;
    setBusyKey(key);
    setMessage(null);
    try {
      await api.createTransfer({
        transferNumber: t.transferNumber,
        itemId: t.itemId,
        fromLocationId: t.fromLocationId,
        toLocationId: t.toLocationId,
        quantity: t.quantity,
        status: "approved",
        reason: t.reason,
        requestedBy: "Stock Controller"
      }, { idempotencyKey: `transfer-${t.transferNumber}` });
      setMessage({ type: "success", text: `Transfer ${t.transferNumber} created: ${t.quantity} x ${t.sku} from ${t.fromLocationCode} to ${t.toLocationCode}.` });
      onActionDone();
    } catch (e) {
      setMessage({ type: "error", text: e.message });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCreatePO(p) {
    if (isViewer) return;
    const key = `po-${p.sku}-${p.destinationLocationId}`;
    setBusyKey(key);
    setMessage(null);
    try {
      await api.createPurchaseOrder({
        poNumber: p.poNumber,
        supplierId: p.supplierId,
        itemId: p.itemId,
        destinationLocationId: p.destinationLocationId,
        quantity: p.quantity,
        unitCost: p.unitCost,
        status: "recommended",
        expectedDate: p.expectedDate
      }, { idempotencyKey: `purchase-order-${p.poNumber}` });
      setMessage({ type: "success", text: `Purchase recommendation ${p.poNumber} recorded for ${p.quantity} x ${p.sku} (${p.destinationLocationCode}).` });
      onActionDone();
    } catch (e) {
      setMessage({ type: "error", text: e.message });
    } finally {
      setBusyKey(null);
    }
  }

  if (loading && !data) return <LoadingState label="Calculating redistribution plan..." />;
  if (error && !data) return <ErrorState message={error} onRetry={onRetry} />;
  if (!data) return null;

  const s = data.summary;

  return (
    <div className="page-stack">
      {message && (
        <div className={`notice notice-${message.type}`}>
          <span>{message.text}</span>
          <button className="notice-dismiss" onClick={() => setMessage(null)}>Dismiss</button>
        </div>
      )}

      <div className="decision-hero">
        <div className="decision-hero-main">
          <div className="decision-kicker">Decision rule</div>
          <h2 className="decision-title">Transfer first. Purchase only the remainder.</h2>
          <p className="decision-copy">The engine checks safe surplus at every First Pack branch before recommending procurement. Donor stock is protected for its own demand.</p>
        </div>
        <div className="decision-stats">
          <div><span>Redistribution only</span><strong>{formatNumber(s.redistributionOnly || 0)}</strong></div>
          <div><span>Mixed decisions</span><strong>{formatNumber(s.mixed || 0)}</strong></div>
          <div><span>Procurement only</span><strong>{formatNumber(s.procurementOnly ?? Math.max(0, s.totalRecommendations - s.redistributionOnly - s.mixed))}</strong></div>
        </div>
      </div>

      <div className="metrics-grid metrics-grid-4">
        <MetricCard label="Lines needing action" value={formatNumber(s.totalRecommendations)} meta={`${s.redistributionOnly || 0} redistribution - ${s.mixed || 0} mixed`} tone={s.totalRecommendations > 0 ? "warn" : "default"} />
        <MetricCard label="Suggested transfers" value={formatNumber(s.transferActions)} meta={`${formatNumber(s.unitsToTransfer)} units to rebalance`} tone="accent" />
        <MetricCard label="Suggested purchases" value={formatNumber(s.procurementActions)} meta={`${formatNumber(s.unitsToProcure)} units to procure`} />
        <MetricCard label="Estimated cost impact" value={formatCurrency(s.estimatedProcurementCost)} meta={`Transfer cost ${formatCurrency(s.estimatedTransferCost)}`} />
      </div>

      <div className="grid-2">
        <Panel title="Transfer recommendations" subtitle="Surplus stock is checked across the network before any purchase is recommended.">
          {data.transferRecommendations.length === 0 ? (
            <EmptyState title="No transfers required" message="No location has a shortage that can be covered by surplus stock elsewhere." />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>From</th>
                    <th>To</th>
                    <th>Item</th>
                    <th className="num">Qty</th>
                    <th className="num">Cost</th>
                    <th className="num">Lead</th>
                    <th>Reason</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {data.transferRecommendations.map((t) => (
                    <TransferRow key={`${t.transferNumber}-${t.sku}-${t.fromLocationId}-${t.toLocationId}`} t={t} busy={busyKey === `${t.sku}-${t.fromLocationId}-${t.toLocationId}`} onCreate={handleCreateTransfer} disabled={isViewer} disabledTitle={viewerTitle} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Branch comparison" subtitle="Shortage and how the engine proposes to cover it by location.">
          <BranchComparison recs={data.recommendations || []} />
        </Panel>
      </div>

      <Panel title="Purchase recommendations" subtitle="Only the remaining shortage after redistribution is recommended for purchase.">
        {data.procurementRecommendations.length === 0 ? (
          <EmptyState title="No purchases required" message="All projected shortages can be resolved through redistribution or existing incoming stock." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Destination</th>
                  <th>Supplier</th>
                  <th className="num">Qty</th>
                  <th className="num">Unit cost</th>
                  <th className="num">Est. cost</th>
                  <th>Expected</th>
                  <th>Reason</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {data.procurementRecommendations.map((p) => (
                  <tr key={`${p.poNumber}-${p.sku}-${p.destinationLocationId}`}>
                    <td><div className="cell-primary">{p.itemName}</div><div className="cell-secondary">{p.sku}</div></td>
                    <td>{p.destinationLocationName}</td>
                    <td><div className="cell-primary">{p.supplierName}</div><div className="cell-secondary">Lead {p.supplierLeadDays} days</div></td>
                    <td className="num">{p.quantity}</td>
                    <td className="num">{formatCurrency(p.unitCost)}</td>
                    <td className="num">{formatCurrency(p.estimatedCost)}</td>
                    <td>{p.expectedDate}</td>
                    <td className="muted">{p.reason}</td>
                    <td>
                      <button className="btn btn-small btn-secondary" disabled={isViewer || busyKey === `po-${p.sku}-${p.destinationLocationId}`} title={isViewer ? viewerTitle : "Record this purchase recommendation"} onClick={() => handleCreatePO(p)}>Record</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Decision detail" subtitle="How each shortage was resolved: redistribute, procure, or a combination.">
        {data.recommendations.length === 0 ? (
          <EmptyState title="No shortage lines" message="All monitored items are within acceptable stock cover." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Location</th>
                  <th>Item</th>
                  <th>Risk</th>
                  <th className="num">On hand</th>
                  <th className="num">Available</th>
                  <th className="num">Required (30d)</th>
                  <th className="num">Pipeline (30d)</th>
                  <th className="num">Shortage</th>
                  <th>Resolution</th>
                </tr>
              </thead>
              <tbody>
                {data.recommendations.map((r) => (
                  <tr key={`${r.itemId}-${r.locationId}`}>
                    <td><div className="cell-primary">{r.locationName}</div><div className="cell-secondary">{r.city}</div></td>
                    <td><div className="cell-primary">{r.itemName}</div><div className="cell-secondary">{r.sku}</div></td>
                    <td><StatusBadge tone={statusTone(r.risk)}>{relativeRiskLabel(r.risk)}</StatusBadge></td>
                    <td className="num">{r.quantityOnHand}</td>
                    <td className="num">{r.available}</td>
                    <td className="num">{r.required30}</td>
                    <td className="num">{r.pipelineDemand30 > 0 ? <span className="warn-text">{r.pipelineDemand30}</span> : 0}</td>
                    <td className="num"><strong>{r.shortage}</strong></td>
                    <td>
                      {r.resolution === "redistribute" && <StatusBadge tone="accent">Redistribute</StatusBadge>}
                      {r.resolution === "procure" && <StatusBadge tone="warn">Procure</StatusBadge>}
                      {r.resolution === "redistribute_and_procure" && <StatusBadge tone="warn">Transfer + Procure</StatusBadge>}
                    </td>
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
