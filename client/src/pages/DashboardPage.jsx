import React from "react";
import { MetricCard, Panel, StatusBadge, LoadingState, ErrorState, EmptyState, ProgressBar } from "../components/ui.jsx";
import { formatCurrency, formatNumber, formatDate, statusTone, relativeRiskLabel, monthShort } from "../utils.js";

function TrendBars({ data }) {
  if (!data || data.length === 0) return <div className="muted">No movement data.</div>;
  const max = Math.max(...data.map(d => d.qty), 1);
  return (
    <div className="bar-chart">
      {data.map((d) => (
        <div className="bar-col" key={d.ym}>
          <div className="bar-value">{d.qty}</div>
          <div className="bar-track">
            <div className="bar-fill" style={{ height: `${Math.max(4, (d.qty / max) * 100)}%` }} title={`${d.ym}: ${d.qty}`} />
          </div>
          <div className="bar-label">{monthShort(d.ym)}</div>
        </div>
      ))}
    </div>
  );
}

function HorizontalBars({ data, labelKey, valueKey, valueFormat }) {
  if (!data || data.length === 0) return <div className="muted">No data.</div>;
  const max = Math.max(...data.map(d => Number(d[valueKey]) || 0), 1);
  return (
    <div className="hbar-list">
      {data.map((d) => {
        const val = Number(d[valueKey]) || 0;
        return (
          <div className="hbar-row" key={d[labelKey] + String(val)}>
            <div className="hbar-label" title={d[labelKey]}>{d[labelKey]}</div>
            <div className="hbar-track"><div className="hbar-fill" style={{ width: `${(val / max) * 100}%` }} /></div>
            <div className="hbar-value">{valueFormat ? valueFormat(val) : val}</div>
          </div>
        );
      })}
    </div>
  );
}

function StatPill({ label, value, tone = "" }) {
  return (
    <div className="mini-stat">
      <span className="mini-stat-label">{label}</span>
      <span className={`mini-stat-value ${tone}`.trim()}>{value}</span>
    </div>
  );
}

export default function DashboardPage({ data, loading, error, onRetry }) {
  if (loading && !data) return <LoadingState label="Loading dashboard..." />;
  if (error && !data) return <ErrorState message={error} onRetry={onRetry} />;
  if (!data) return null;

  const k = data.kpis;
  const topRecommendations = (data.recommendations || []).slice(0, 6);
  const topMovements = (data.recentMovements || []).slice(0, 8);

  return (
    <div className="page-stack">
      <div className="dash-top">
        <div className="dash-left">
          <Panel title="Inventory health" subtitle="Current stock position across the network.">
            <div className="metric-hero">
              <div className="metric-hero-label">Units available</div>
              <div className="metric-hero-value">{formatNumber(k.unitsOnHand)}</div>
              <div className="metric-hero-meta">{formatCurrency(k.stockValue)} total stock value across {k.locationCount} locations</div>
            </div>
            <div className="mini-stats">
              <StatPill label="Stockout risks" value={formatNumber(k.stockoutRisks)} tone={k.stockoutRisks > 0 ? "danger" : "good"} />
              <StatPill label="Low-stock lines" value={formatNumber(k.lowRisks)} tone={k.lowRisks > 0 ? "warn" : ""} />
              <StatPill label="Open jobs" value={formatNumber(k.openJobs)} />
            </div>
          </Panel>

          <Panel title="Weekly movement" subtitle="Demand pressure and replenishment activity.">
            <div className="metric-hero metric-hero-sm">
              <div className="metric-hero-label">Transfer opportunities</div>
              <div className="metric-hero-value">{formatNumber(k.transferRecommendations)}</div>
              <div className="metric-hero-meta">Estimated transfer cost {formatCurrency(k.estimatedTransferCost)}. Transfers are checked before procurement.</div>
            </div>
            <div className="mini-stats">
              <StatPill label="Procurement lines" value={formatNumber(k.procurementRecommendations)} tone={k.procurementRecommendations > 0 ? "warn" : "good"} />
              <StatPill label="Open alerts" value={formatNumber(k.openAlerts)} tone={k.criticalAlerts > 0 ? "danger" : ""} />
            </div>
          </Panel>
        </div>

        <Panel title="Demand trend" subtitle="Network issue volume over the last 6 months." className="panel-grow">
          <div className="chart-head">
            <div>
              <div className="chart-kicker">Consumption trend</div>
              <div className="chart-big">{formatNumber((data.demandTrend || []).reduce((s,d)=>s + (d.qty||0),0))} <span className="chart-big-unit">units issued</span></div>
            </div>
            <div className="chart-legend">
              <span className="legend-dot" /> Monthly issues
            </div>
          </div>
          <TrendBars data={data.demandTrend} />
        </Panel>

        <div className="dash-right">
          <Panel title="Stock risk" subtitle="Locations with the highest recent issue volume.">
            <div className="risk-summary">
              <div className="risk-summary-item">
                <span className="risk-summary-label">Critical alerts</span>
                <span className={`risk-summary-value ${k.criticalAlerts > 0 ? "danger" : ""}`}>{formatNumber(k.criticalAlerts)}</span>
              </div>
              <div className="risk-summary-item">
                <span className="risk-summary-label">Projected shortages</span>
                <span className={`risk-summary-value ${k.stockoutRisks > 0 ? "danger" : ""}`}>{formatNumber(k.stockoutRisks)}</span>
              </div>
            </div>
            <HorizontalBars data={(data.demandByLocation || []).slice(0, 5)} labelKey="name" valueKey="issued_30d" valueFormat={(v) => `${formatNumber(v)} units`} />
          </Panel>

          <Panel title="Redistribution" subtitle="Where the network can cover demand internally.">
            <div className="metric-hero metric-hero-sm">
              <div className="metric-hero-label">Estimated procurement avoided</div>
              <div className="metric-hero-value">{formatCurrency(k.estimatedProcurementCost)}</div>
              <div className="metric-hero-meta">Based on current recommendations. Actual savings depend on transfer approval and execution.</div>
            </div>
          </Panel>
        </div>
      </div>

      <div className="dash-bottom">
        <Panel title="Priority actions" subtitle="Redistribute before purchasing. Recommendations are based on forecast and live job demand.">
          {topRecommendations.length === 0 ? (
            <EmptyState title="No immediate actions" message="Current stock levels cover projected demand for the next 30 days." />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Location</th>
                    <th>Risk</th>
                    <th className="num">On hand</th>
                    <th className="num">Required (30d)</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {topRecommendations.map((r) => (
                    <tr key={`${r.itemId}-${r.locationId}`}>
                      <td>
                        <div className="cell-primary">{r.itemName}</div>
                        <div className="cell-secondary">{r.sku}</div>
                      </td>
                      <td>{r.locationName}</td>
                      <td><StatusBadge tone={statusTone(r.risk)}>{relativeRiskLabel(r.risk)}</StatusBadge></td>
                      <td className="num">{r.quantityOnHand}</td>
                      <td className="num">{r.required30}</td>
                      <td>
                        {r.resolution === "redistribute" && <StatusBadge tone="accent">Transfer {r.transfers.reduce((s,t)=>s+t.quantity,0)} units</StatusBadge>}
                        {r.resolution === "procure" && <StatusBadge tone="warn">Procure {r.procurement?.quantity}</StatusBadge>}
                        {r.resolution === "redistribute_and_procure" && (
                          <div className="cell-stack">
                            <StatusBadge tone="accent">Transfer {r.transfers.reduce((s,t)=>s+t.quantity,0)}</StatusBadge>
                            <StatusBadge tone="warn">Procure {r.procurement?.quantity}</StatusBadge>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Stock value by location" subtitle="Where working capital is currently held.">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Location</th>
                  <th className="num">Value</th>
                  <th>Share</th>
                </tr>
              </thead>
              <tbody>
                {(data.valueByLocation || []).map((l) => (
                  <tr key={l.location_id}>
                    <td>
                      <div className="cell-primary">{l.name}</div>
                      <div className="cell-secondary">{formatNumber(l.units)} units</div>
                    </td>
                    <td className="num">{formatCurrency(l.value)}</td>
                    <td style={{ minWidth: 120 }}>
                      <ProgressBar value={l.value} max={Math.max(...(data.valueByLocation || []).map(x => x.value), 1)} tone="neutral" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>

      <Panel title="Recent inventory activity" subtitle="Latest issues, receipts, and transfers across all locations.">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Date</th><th>Type</th><th>Item</th><th>Location</th><th className="num">Qty</th><th>Reference</th></tr></thead>
            <tbody>
              {topMovements.map((m) => (
                <tr key={m.id}>
                  <td>{formatDate(m.created_at)}</td>
                  <td><StatusBadge tone={m.movement_type === 'issue' ? 'warn' : m.movement_type === 'receipt' ? 'good' : 'accent'}>{m.movement_type.replace('_',' ')}</StatusBadge></td>
                  <td><div className="cell-primary">{m.item_name}</div><div className="cell-secondary">{m.sku}</div></td>
                  <td>{m.location_name}</td>
                  <td className="num">{m.quantity}</td>
                  <td className="muted">{m.reference_id || m.reference_type || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
