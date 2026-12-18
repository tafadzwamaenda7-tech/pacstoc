import React, { useMemo, useState } from "react";
import { Panel, StatusBadge, LoadingState, ErrorState, EmptyState, MetricCard } from "../components/ui.jsx";
import { formatNumber, formatCurrency, statusTone, relativeRiskLabel, monthShort } from "../utils.js";

function SparkBars({ history }) {
  if (!history || history.length === 0) return null;
  const max = Math.max(...history.map(h => h.quantity), 1);
  return (
    <div className="sparkbars" title="Last 12 months usage">
      {history.map((h) => (
        <div key={h.month} className="sparkbar-wrap">
          <div className="sparkbar" style={{ height: `${Math.max(2, (h.quantity / max) * 100)}%` }} />
        </div>
      ))}
    </div>
  );
}

function TrendBars({ data }) {
  if (!data || data.length === 0) return <div className="muted">No movement data.</div>;
  const max = Math.max(...data.map(d => d.qty), 1);
  return (
    <div className="bar-chart">
      {data.map((d) => (
        <div className="bar-col" key={d.month}>
          <div className="bar-value">{d.qty}</div>
          <div className="bar-track">
            <div className="bar-fill" style={{ height: `${Math.max(4, (d.qty / max) * 100)}%` }} title={`${d.month}: ${d.qty}`} />
          </div>
          <div className="bar-label">{monthShort(d.month)}</div>
        </div>
      ))}
    </div>
  );
}

export default function ForecastPage({ data, locations, loading, error, onRetry, onFilterChange, filters }) {
  const [selected, setSelected] = useState(null);

  const rows = data?.items || [];
  const summary = data?.summary;

  const filtered = useMemo(() => rows, [rows]);

  const selectedRow = useMemo(() => {
    if (!selected) return null;
    return rows.find(r => r.itemId === selected.itemId && r.locationId === selected.locationId) || null;
  }, [rows, selected]);

  const aggregateHistory = useMemo(() => {
    if (!filtered.length) return [];
    const base = filtered[0].history || [];
    return base.map((h, idx) => ({
      month: h.month,
      qty: filtered.reduce((sum, r) => sum + (Number(r.history?.[idx]?.quantity) || 0), 0)
    }));
  }, [filtered]);

  const signals = useMemo(() => {
    const rising = [...filtered].filter(r => r.demandStatus === "rising").sort((a,b) => (b.growthPct||0) - (a.growthPct||0)).slice(0, 4);
    const shortages = [...filtered].filter(r => r.expectedShortageDate).sort((a,b) => String(a.expectedShortageDate).localeCompare(String(b.expectedShortageDate))).slice(0, 4);
    return { rising, shortages };
  }, [filtered]);

  if (loading && !data) return <LoadingState label="Loading forecast..." />;
  if (error && !data) return <ErrorState message={error} onRetry={onRetry} />;

  return (
    <div className="page-stack">
      {summary && (
        <div className="metrics-grid">
          <MetricCard label="Forecast (30 days)" value={formatNumber(summary.totalForecastUnits30)} meta={`${formatCurrency(summary.totalForecastValue30)} projected demand value`} tone="accent" />
          <MetricCard label="Stockout risks" value={formatNumber(summary.stockoutRisks)} meta="Lines projected to stock out within the planning window" tone={summary.stockoutRisks > 0 ? "danger" : "default"} />
          <MetricCard label="Rising demand" value={formatNumber(summary.risingDemand)} meta="Items with upward consumption trend" tone={summary.risingDemand > 0 ? "warn" : "default"} />
          <MetricCard label="Lines analysed" value={formatNumber(summary.totalLines)} meta={`${summary.windowMonths}-month history window`} />
        </div>
      )}

      <div className="grid-2">
        <Panel
          title="Demand outlook"
          subtitle="Aggregated issue history for the selected filter. Use this to confirm trend before acting on recommendations."
          action={
            <div className="filters">
              <label className="filter">
                <span>Window</span>
                <select value={filters.months} onChange={(e) => onFilterChange({ ...filters, months: Number(e.target.value) })}>
                  <option value={3}>3 months</option>
                  <option value={6}>6 months</option>
                  <option value={12}>12 months</option>
                </select>
              </label>
              <label className="filter">
                <span>Location</span>
                <select value={filters.locationId || ""} onChange={(e) => onFilterChange({ ...filters, locationId: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">All locations</option>
                  {locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </label>
            </div>
          }
        >
          <div className="chart-head">
            <div>
              <div className="chart-kicker">Combined monthly usage</div>
              <div className="chart-big">{formatNumber(aggregateHistory.reduce((s,d)=>s+d.qty,0))} <span className="chart-big-unit">units / 12 months</span></div>
            </div>
            <div className="chart-legend"><span className="legend-dot" /> Actual issues</div>
          </div>
          <TrendBars data={aggregateHistory} />
        </Panel>

        <Panel title="Planning signals" subtitle="Items that need attention based on the current forecast.">
          <div className="signal-block">
            <div className="signal-heading">Rising demand</div>
            {signals.rising.length === 0 ? <div className="muted">No rising-demand lines in this view.</div> : (
              <div className="signal-list">
                {signals.rising.map((r) => (
                  <button key={`${r.itemId}-${r.locationId}`} className="signal-item" onClick={() => setSelected({ itemId: r.itemId, locationId: r.locationId })}>
                    <span className="signal-main">
                      <span className="signal-title">{r.itemName}</span>
                      <span className="signal-sub">{r.locationCode} · {r.sku}</span>
                    </span>
                    <StatusBadge tone="warn">+{r.growthPct}%</StatusBadge>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="signal-block">
            <div className="signal-heading">Nearest projected shortages</div>
            {signals.shortages.length === 0 ? <div className="muted">No projected shortage dates in this view.</div> : (
              <div className="signal-list">
                {signals.shortages.map((r) => (
                  <button key={`${r.itemId}-${r.locationId}`} className="signal-item" onClick={() => setSelected({ itemId: r.itemId, locationId: r.locationId })}>
                    <span className="signal-main">
                      <span className="signal-title">{r.itemName}</span>
                      <span className="signal-sub">{r.locationCode} · {r.expectedShortageDate}</span>
                    </span>
                    <StatusBadge tone="danger">Shortage</StatusBadge>
                  </button>
                ))}
              </div>
            )}
          </div>
        </Panel>
      </div>

      <Panel
        title="Forecast by item and location"
        subtitle="Select a row to see the planning inputs, projected shortage timing, and recommendation rationale."
      >
        {filtered.length === 0 ? <EmptyState title="No forecast data" message="There are no stock lines matching the selected filters." /> : (
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Stock item</th>
                  <th>Location</th>
                  <th className="num">Avg / mo</th>
                  <th className="num">Current mo.</th>
                  <th className="num">Forecast next mo.</th>
                  <th className="num">30d</th>
                  <th className="num">60d</th>
                  <th className="num">90d</th>
                  <th className="num">On hand</th>
                  <th className="num">Pipeline (30d)</th>
                  <th>Demand</th>
                  <th>Risk</th>
                  <th>12-mo usage</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr
                    key={`${r.itemId}-${r.locationId}`}
                    className={`row-clickable ${selectedRow && selectedRow.itemId === r.itemId && selectedRow.locationId === r.locationId ? "row-selected" : ""}`}
                    onClick={() => setSelected({ itemId: r.itemId, locationId: r.locationId })}
                  >
                    <td>
                      <div className="cell-primary">{r.itemName}</div>
                      <div className="cell-secondary">{r.sku} · {r.brand}</div>
                    </td>
                    <td><div className="cell-primary">{r.locationCode}</div><div className="cell-secondary">{r.city}</div></td>
                    <td className="num">{formatNumber(r.avgMonthlyUsage)}</td>
                    <td className="num">{formatNumber(r.currentMonthUsage)}</td>
                    <td className="num"><strong>{formatNumber(r.forecastNextMonth)}</strong></td>
                    <td className="num">{formatNumber(r.forecast30Days)}</td>
                    <td className="num">{formatNumber(r.forecast60Days)}</td>
                    <td className="num">{formatNumber(r.forecast90Days)}</td>
                    <td className="num">{formatNumber(r.available)} <span className="muted">/ {formatNumber(r.quantityOnHand)}</span></td>
                    <td className="num">{r.pipelineDemand30 > 0 ? <span className="warn-text">{formatNumber(r.pipelineDemand30)}</span> : <span className="muted">0</span>}</td>
                    <td>
                      <StatusBadge tone={r.demandStatus === 'rising' ? 'warn' : r.demandStatus === 'declining' ? 'neutral' : 'good'}>
                        {r.demandStatus === 'rising' ? `Rising ${r.growthPct}%` : r.demandStatus === 'declining' ? `Declining ${r.growthPct}%` : 'Stable'}
                      </StatusBadge>
                    </td>
                    <td><StatusBadge tone={statusTone(r.risk)}>{relativeRiskLabel(r.risk)}</StatusBadge></td>
                    <td className="spark-cell"><SparkBars history={r.history} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {selectedRow && (
        <Panel title="Forecast detail" subtitle={`${selectedRow.itemName} (${selectedRow.sku}) · ${selectedRow.locationName}`}>
          <div className="detail-grid">
            <div className="detail-block">
              <h3 className="detail-heading">Planning inputs</h3>
              <dl className="detail-list">
                <div><dt>Average monthly usage (selected window)</dt><dd>{formatNumber(selectedRow.avgMonthlyUsage)} units</dd></div>
                <div><dt>3 / 6 / 12 month averages</dt><dd>{selectedRow.avg3} / {selectedRow.avg6} / {selectedRow.avg12}</dd></div>
                <div><dt>Trend</dt><dd>{selectedRow.trendPerMonth > 0 ? '+' : ''}{selectedRow.trendPerMonth} units/month</dd></div>
                <div><dt>Seasonal index (next month)</dt><dd>{selectedRow.seasonalIndex}</dd></div>
                <div><dt>Open job pipeline demand</dt><dd>30d: {selectedRow.pipelineDemand30} · 60d: {selectedRow.pipelineDemand60} · 90d: {selectedRow.pipelineDemand90}</dd></div>
              </dl>
            </div>
            <div className="detail-block">
              <h3 className="detail-heading">Stock position</h3>
              <dl className="detail-list">
                <div><dt>On hand / reserved / incoming</dt><dd>{selectedRow.quantityOnHand} / {selectedRow.quantityReserved} / {selectedRow.quantityIncoming}</dd></div>
                <div><dt>Available now</dt><dd>{selectedRow.available} units</dd></div>
                <div><dt>Safety stock / reorder point</dt><dd>{selectedRow.safetyStock} / {selectedRow.reorderPoint}</dd></div>
                <div><dt>Projected end-of-month position</dt><dd className={selectedRow.projectedEndOfMonth < 0 ? 'danger-text' : ''}>{selectedRow.projectedEndOfMonth} units</dd></div>
                <div><dt>Months of cover</dt><dd>{selectedRow.monthsOfCover}</dd></div>
              </dl>
            </div>
            <div className="detail-block">
              <h3 className="detail-heading">Forecast output</h3>
              <dl className="detail-list">
                <div><dt>Forecast next month</dt><dd><strong>{selectedRow.forecastNextMonth} units</strong></dd></div>
                <div><dt>Expected shortage date</dt><dd className={selectedRow.expectedShortageDate ? 'danger-text' : ''}>{selectedRow.expectedShortageDate || 'No shortage projected'}</dd></div>
                <div><dt>Confidence</dt><dd>{selectedRow.confidence || '-'}%</dd></div>
                <div><dt>30 / 60 / 90 day forecast</dt><dd>{selectedRow.forecast30Days} / {selectedRow.forecast60Days} / {selectedRow.forecast90Days}</dd></div>
                <div><dt>Unit cost / forecast value (30d)</dt><dd>{formatCurrency(selectedRow.unitCost)} / {formatCurrency(selectedRow.unitCost * selectedRow.forecast30Days)}</dd></div>
                <div><dt>Recommendation</dt><dd>{selectedRow.risk === 'stockout' || selectedRow.risk === 'low' ? 'Check network surplus for redistribution; procure only if no surplus exists.' : 'No immediate replenishment action required.'}</dd></div>
                <div><dt>Why this forecast</dt><dd>{(selectedRow.factors||[]).join('; ') || '-'}</dd></div>
              </dl>
            </div>
          </div>
          <div className="history-chart">
            <h3 className="detail-heading">Monthly usage history (last 12 months)</h3>
            <div className="history-bars">
              {selectedRow.history.map((h) => {
                const max = Math.max(...selectedRow.history.map(x => x.quantity), 1);
                return (
                  <div className="history-col" key={h.month}>
                    <div className="history-val">{h.quantity}</div>
                    <div className="history-track"><div className="history-fill" style={{ height: `${Math.max(4, (h.quantity / max) * 100)}%` }} /></div>
                    <div className="history-label">{monthShort(h.month)}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </Panel>
      )}
    </div>
  );
}
