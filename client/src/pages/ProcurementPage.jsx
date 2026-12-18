import React, { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Panel, StatusBadge, LoadingState, ErrorState, EmptyState, MetricCard } from "../components/ui.jsx";
import { formatCurrency, formatNumber, formatDate, statusTone } from "../utils.js";
import { api } from "../api.js";
import { useRole } from "../hooks/useRole.js";

function StatusSummary({ items }) {
  const groups = [
    { key: "recommended", label: "Recommended" },
    { key: "approved", label: "Approved" },
    { key: "ordered", label: "Ordered" },
    { key: "received", label: "Received" }
  ];
  const max = Math.max(...groups.map(g => items.filter(p => p.status === g.key).length), 1);
  return (
    <div className="status-summary">
      {groups.map((g) => {
        const count = items.filter(p => p.status === g.key).length;
        return (
          <div className="status-summary-row" key={g.key}>
            <span className="status-summary-label">{g.label}</span>
            <div className="status-summary-track"><div className={`status-summary-fill status-${g.key}`} style={{ width: `${(count / max) * 100}%` }} /></div>
            <span className="status-summary-count">{count}</span>
          </div>
        );
      })}
    </div>
  );
}

export default function ProcurementPage({ purchaseOrders, transfers, suppliers, loading, error, onRetry, onActionDone }) {
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const [searchParams] = useSearchParams();
  const focusPoId = Number(searchParams.get("po")) || null;
  const focusTransferId = Number(searchParams.get("transfer")) || null;
  const { isViewer } = useRole();
  const viewerTitle = "View-only role: switch to a manager or controller to take this action.";

  useEffect(() => {
    const id = focusPoId ? `po-${focusPoId}` : focusTransferId ? `transfer-${focusTransferId}` : null;
    if (!id) return;
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [focusPoId, focusTransferId, purchaseOrders, transfers]);

  async function updatePO(id, status) {
    if (isViewer) return;
    setBusy(`po-${id}`);
    setMsg(null);
    try {
      await api.updatePurchaseOrderStatus(id, status);
      setMsg({ type: "success", text: `Purchase order updated to ${status}.` });
      onActionDone();
    } catch (e) { setMsg({ type: "error", text: e.message }); }
    finally { setBusy(null); }
  }

  async function updateTransfer(id, status) {
    if (isViewer) return;
    setBusy(`tr-${id}`);
    setMsg(null);
    try {
      await api.updateTransferStatus(id, status);
      setMsg({ type: "success", text: `Transfer updated to ${status}.` });
      onActionDone();
    } catch (e) { setMsg({ type: "error", text: e.message }); }
    finally { setBusy(null); }
  }

  if (loading && !purchaseOrders) return <LoadingState label="Loading procurement data..." />;
  if (error && !purchaseOrders) return <ErrorState message={error} onRetry={onRetry} />;

  const pos = purchaseOrders || [];
  const trs = transfers || [];
  const openPOValue = pos.filter(p => ["recommended","approved","ordered"].includes(p.status)).reduce((s,p) => s + (p.total_cost || 0), 0);
  const pendingTransfers = trs.filter(t => ["recommended","approved","in_transit"].includes(t.status)).length;
  const supplierSpend = (suppliers || []).map(s => ({
    name: s.name,
    spend: pos.filter(p => p.supplier_id === s.id).reduce((sum,p) => sum + (p.total_cost || 0), 0),
    lead: s.lead_time_days,
    reliability: Math.round((s.reliability_score || 0) * 100)
  })).sort((a,b) => b.spend - a.spend).slice(0, 5);

  return (
    <div className="page-stack">
      {msg && <div className={`notice notice-${msg.type}`}><span>{msg.text}</span><button className="notice-dismiss" onClick={()=>setMsg(null)}>Dismiss</button></div>}

      <div className="metrics-grid metrics-grid-4">
        <MetricCard label="Open PO value" value={formatCurrency(openPOValue)} meta="Recommended, approved and ordered" />
        <MetricCard label="Purchase orders" value={formatNumber(pos.length)} meta={`${pos.filter(p=>p.status==='recommended').length} recommendations`} />
        <MetricCard label="Pending transfers" value={formatNumber(pendingTransfers)} meta={`${trs.filter(t=>t.status==='completed').length} completed`} tone="accent" />
        <MetricCard label="Active suppliers" value={formatNumber((suppliers || []).length)} meta="Lead times used in planning" />
      </div>

      <div className="grid-2">
        <Panel title="Purchase pipeline" subtitle="Where approved spend is currently sitting. Clearing the pipeline keeps stock decisions accurate.">
          <div className="pipeline-hero">
            <div>
              <div className="pipeline-label">Open commitment</div>
              <div className="pipeline-value">{formatCurrency(openPOValue)}</div>
            </div>
            <div className="pipeline-delta">Recommended + approved + ordered</div>
          </div>
          <StatusSummary items={pos} />
        </Panel>

        <Panel title="Supplier overview" subtitle="Lead time and reliability influence purchase timing.">
          {supplierSpend.length === 0 ? <div className="muted">No suppliers recorded.</div> : (
            <div className="supplier-list">
              {supplierSpend.map((s) => (
                <div className="supplier-row" key={s.name}>
                  <div className="supplier-main">
                    <span className="supplier-name">{s.name}</span>
                    <span className="supplier-sub">{s.lead} day lead - {s.reliability}% reliability</span>
                  </div>
                  <div className="supplier-spend">{formatCurrency(s.spend)}</div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <Panel title="Purchase orders" subtitle="Procurement is only recommended after network redistribution has been considered.">
        {pos.length === 0 ? <EmptyState title="No purchase orders" message="No purchase recommendations have been recorded yet. Generate them from the Redistribution page." /> : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>PO</th>
                  <th>Item</th>
                  <th>Destination</th>
                  <th>Supplier</th>
                  <th className="num">Qty</th>
                  <th className="num">Total</th>
                  <th>Expected</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {pos.map((p) => (
                  <tr id={`po-${p.id}`} key={p.id} className={focusPoId === p.id ? "row-selected" : ""}>
                    <td><div className="cell-primary">{p.po_number}</div><div className="cell-secondary">{formatDate(p.created_at)}</div></td>
                    <td><div className="cell-primary">{p.item_name}</div><div className="cell-secondary">{p.sku}</div></td>
                    <td>{p.destination_name}</td>
                    <td>{p.supplier_name}</td>
                    <td className="num">{p.quantity}</td>
                    <td className="num">{formatCurrency(p.total_cost)}</td>
                    <td>{formatDate(p.expected_date)}</td>
                    <td><StatusBadge tone={statusTone(p.status)}>{p.status.replace('_',' ')}</StatusBadge></td>
                    <td>
                      <div className="action-row">
                        {p.status === 'recommended' && <button className="btn btn-small" disabled={isViewer || busy===`po-${p.id}`} title={isViewer ? viewerTitle : "Approve purchase order"} onClick={()=>updatePO(p.id,'approved')}>Approve</button>}
                        {p.status === 'approved' && <button className="btn btn-small" disabled={isViewer || busy===`po-${p.id}`} title={isViewer ? viewerTitle : "Mark as ordered"} onClick={()=>updatePO(p.id,'ordered')}>Mark ordered</button>}
                        {p.status === 'ordered' && <button className="btn btn-small" disabled={isViewer || busy===`po-${p.id}`} title={isViewer ? viewerTitle : "Receive stock into inventory"} onClick={()=>updatePO(p.id,'received')}>Receive stock</button>}
                        {['recommended','approved','ordered'].includes(p.status) && <button className="btn btn-small btn-ghost" disabled={isViewer || busy===`po-${p.id}`} title={isViewer ? viewerTitle : "Cancel purchase order"} onClick={()=>updatePO(p.id,'cancelled')}>Cancel</button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Transfer activity" subtitle="Track redistribution from approval through dispatch and receipt.">
        {trs.length === 0 ? <EmptyState title="No transfers" message="No transfers have been created yet. Create them from the Redistribution page." /> : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Transfer</th>
                  <th>Item</th>
                  <th>From</th>
                  <th>To</th>
                  <th className="num">Qty</th>
                  <th>Status</th>
                  <th>Reason</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {trs.map((t) => (
                  <tr id={`transfer-${t.id}`} key={t.id} className={focusTransferId === t.id ? "row-selected" : ""}>
                    <td><div className="cell-primary">{t.transfer_number}</div><div className="cell-secondary">{formatDate(t.created_at)}</div></td>
                    <td><div className="cell-primary">{t.item_name}</div><div className="cell-secondary">{t.sku}</div></td>
                    <td>{t.from_name}</td>
                    <td>{t.to_name}</td>
                    <td className="num">{t.quantity}</td>
                    <td><StatusBadge tone={statusTone(t.status)}>{t.status.replace('_',' ')}</StatusBadge></td>
                    <td className="muted">{t.reason || '-'}</td>
                    <td>
                      <div className="action-row">
                        {t.status === 'recommended' && <button className="btn btn-small" disabled={isViewer || busy===`tr-${t.id}`} title={isViewer ? viewerTitle : "Approve transfer"} onClick={()=>updateTransfer(t.id,'approved')}>Approve</button>}
                        {t.status === 'approved' && <button className="btn btn-small" disabled={isViewer || busy===`tr-${t.id}`} title={isViewer ? viewerTitle : "Mark as dispatched"} onClick={()=>updateTransfer(t.id,'in_transit')}>Dispatch</button>}
                        {t.status === 'in_transit' && <button className="btn btn-small" disabled={isViewer || busy===`tr-${t.id}`} title={isViewer ? viewerTitle : "Receive transfer"} onClick={()=>updateTransfer(t.id,'completed')}>Receive</button>}
                        {['recommended','approved','in_transit'].includes(t.status) && <button className="btn btn-small btn-ghost" disabled={isViewer || busy===`tr-${t.id}`} title={isViewer ? viewerTitle : "Cancel transfer"} onClick={()=>updateTransfer(t.id,'cancelled')}>Cancel</button>}
                      </div>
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
