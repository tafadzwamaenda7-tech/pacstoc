import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Panel, StatusBadge, LoadingState, ErrorState, EmptyState, MetricCard } from "../components/ui.jsx";
import { formatCurrency, formatNumber, formatDate, statusTone } from "../utils.js";
import { useRole } from "../hooks/useRole.js";

export default function InventoryPage({ stock, locations, jobs, performance, loading, error, onRetry }) {
  const [query, setQuery] = useState("");
  const [locationId, setLocationId] = useState("");
  const [tab, setTab] = useState("stock");
  const [searchParams] = useSearchParams();
  const urlQuery = searchParams.get("q") || "";
  const urlLocation = searchParams.get("location") || "";
  const urlJob = searchParams.get("job") || "";
  const { isViewer } = useRole();
  const viewerTitle = "View-only role: switch to a manager or controller to take this action.";

  useEffect(() => {
    if (urlQuery) setQuery(urlQuery);
    if (urlLocation) setLocationId(urlLocation);
    if (urlJob) setTab("jobs");
  }, [urlQuery, urlLocation, urlJob]);

  const filteredStock = useMemo(() => {
    const q = query.toLowerCase().trim();
    return (stock || []).filter(r => {
      if (locationId && String(r.location_id) !== String(locationId)) return false;
      if (!q) return true;
      return `${r.sku} ${r.item_name} ${r.location_name} ${r.brand} ${r.category}`.toLowerCase().includes(q);
    });
  }, [stock, query, locationId]);

  if (loading && !stock) return <LoadingState label="Loading inventory..." />;
  if (error && !stock) return <ErrorState message={error} onRetry={onRetry} />;

  const totals = {
    units: filteredStock.reduce((s,r) => s + r.quantity_on_hand, 0),
    value: filteredStock.reduce((s,r) => s + (r.quantity_on_hand * r.unit_cost), 0),
    reserved: filteredStock.reduce((s,r) => s + r.quantity_reserved, 0),
  };

  const perfTotals = performance?.totals;

  return (
    <div className="page-stack">
      <div className="metrics-grid metrics-grid-4">
        <MetricCard label="Units on hand (filtered)" value={formatNumber(totals.units)} meta={`${filteredStock.length} stock lines`} />
        <MetricCard label="Stock value (filtered)" value={formatCurrency(totals.value)} meta="Based on unit cost" />
        <MetricCard label="Reserved units" value={formatNumber(totals.reserved)} meta="Allocated to jobs / commitments" />
        <MetricCard label="Dead / slow stock value" value={formatCurrency((perfTotals?.deadStockValue || 0) + (perfTotals?.slowStockValue || 0))} meta={`Dead ${formatCurrency(perfTotals?.deadStockValue || 0)} - Slow ${formatCurrency(perfTotals?.slowStockValue || 0)}`} tone="warn" />
      </div>

      <Panel
        title="Stock register"
        subtitle="See where stock is held across the network before purchasing or transferring."
        action={
          <div className="filters">
            <label className="filter">
              <span>Location</span>
              <select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                <option value="">All locations</option>
                {(locations || []).map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>
            <label className="filter filter-grow">
              <span>Search</span>
              <input type="search" placeholder="SKU, item, brand, location..." value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
          </div>
        }
      >
        <div className="tabs">
          <button className={`tab ${tab === 'stock' ? 'active' : ''}`} onClick={() => setTab('stock')}>Stock by location</button>
          <button className={`tab ${tab === 'performance' ? 'active' : ''}`} onClick={() => setTab('performance')}>Stock performance</button>
          <button className={`tab ${tab === 'jobs' ? 'active' : ''}`} onClick={() => setTab('jobs')}>Job demand pipeline</button>
        </div>

        {isViewer && tab === 'stock' ? (
          <div className="muted" style={{ padding: "8px 0 4px" }} title={viewerTitle}>Stock adjustments are disabled in view-only mode. Use Redistribution/Procurement flows for managed changes.</div>
        ) : null}

        {tab === 'stock' && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Location</th>
                  <th>Item</th>
                  <th>Category</th>
                  <th className="num">On hand</th>
                  <th className="num">Reserved</th>
                  <th className="num">Incoming</th>
                  <th className="num">Available</th>
                  <th className="num">Reorder pt</th>
                  <th className="num">Value</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredStock.map((r) => {
                  const available = r.quantity_on_hand - r.quantity_reserved;
                  const status = available <= 0 ? 'stockout' : available <= r.safety_stock ? 'low' : available <= r.reorder_point ? 'watch' : 'ok';
                  return (
                    <tr key={r.id} className={urlQuery && String(r.sku).toLowerCase() === String(urlQuery).toLowerCase() ? "row-selected" : ""}>
                      <td><div className="cell-primary">{r.location_name}</div><div className="cell-secondary">{r.location_code}</div></td>
                      <td><div className="cell-primary">{r.item_name}</div><div className="cell-secondary">{r.sku} - {r.brand}</div></td>
                      <td>{r.category}</td>
                      <td className="num">{r.quantity_on_hand}</td>
                      <td className="num">{r.quantity_reserved}</td>
                      <td className="num">{r.quantity_incoming}</td>
                      <td className="num"><strong>{available}</strong></td>
                      <td className="num">{r.reorder_point}</td>
                      <td className="num">{formatCurrency(r.quantity_on_hand * r.unit_cost)}</td>
                      <td><StatusBadge tone={statusTone(status)}>{status === 'stockout' ? 'Stockout' : status === 'low' ? 'Low' : status === 'watch' ? 'Watch' : 'Healthy'}</StatusBadge></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filteredStock.length === 0 && <EmptyState title="No stock lines" message="No stock records match the current filters." />}
          </div>
        )}

        {tab === 'performance' && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Category</th>
                  <th className="num">On hand</th>
                  <th className="num">Issued (90d)</th>
                  <th className="num">Avg / month</th>
                  <th className="num">Months cover</th>
                  <th className="num">Stock value</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {(performance?.items || []).map((p) => (
                  <tr key={p.id}>
                    <td><div className="cell-primary">{p.name}</div><div className="cell-secondary">{p.sku} - {p.brand}</div></td>
                    <td>{p.category}</td>
                    <td className="num">{p.on_hand}</td>
                    <td className="num">{p.issued_90d}</td>
                    <td className="num">{p.avgMonthlyDemand}</td>
                    <td className="num">{p.monthsCover > 24 ? '24+' : p.monthsCover}</td>
                    <td className="num">{formatCurrency(p.stockValue)}</td>
                    <td><StatusBadge tone={statusTone(p.status)}>{p.status === 'dead' ? 'Dead stock' : p.status === 'slow' ? 'Slow moving' : p.status === 'fast' ? 'Fast moving' : 'Healthy'}</StatusBadge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'jobs' && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Location</th>
                  <th>Customer</th>
                  <th>Equipment</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Due</th>
                  <th>Parts required</th>
                </tr>
              </thead>
              <tbody>
                {(jobs || []).map((j) => (
                  <tr key={j.id} className={urlJob && String(j.id) === String(urlJob) ? "row-selected" : ""}>
                    <td><div className="cell-primary">{j.job_number}</div><div className="cell-secondary">{formatDate(j.opened_at)}</div></td>
                    <td>{j.location_name}</td>
                    <td>{j.customer_name}</td>
                    <td><div className="cell-primary">{j.equipment_brand || '-'}</div><div className="cell-secondary">{j.equipment_model || ''}</div></td>
                    <td><span className="muted">{j.job_type.replace('_',' ')}</span></td>
                    <td><StatusBadge tone={statusTone(j.status)}>{j.status.replace('_',' ')}</StatusBadge></td>
                    <td>{formatDate(j.due_date)}</td>
                    <td>
                      {j.parts.length === 0 ? <span className="muted">-</span> : (
                        <div className="parts-list">
                          {j.parts.map(p => (
                            <span key={p.id} className="part-pill">{p.sku} x {p.quantity_required - p.quantity_issued}</span>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {(jobs || []).length === 0 && <EmptyState title="No jobs" message="No jobs found." />}
          </div>
        )}
      </Panel>
    </div>
  );
}
