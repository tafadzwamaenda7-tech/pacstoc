import React, { useEffect, useState } from "react";
import { Panel, MetricCard, LoadingState, ErrorState, EmptyState } from "../components/ui.jsx";
import { api } from "../api.js";
import { formatCurrency, formatNumber } from "../utils.js";

export default function IntelligencePage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [aging, setAging] = useState(null);
  const [suppliers, setSuppliers] = useState(null);
  const [warranty, setWarranty] = useState(null);
  const [procForecast, setProcForecast] = useState(null);
  const [heatmap, setHeatmap] = useState(null);
  const [accuracy, setAccuracy] = useState(null);
  const [sim, setSim] = useState({ demandMultiplier: 1, supplierDelayDays: 0, extraJobs: 0, transferQty: 0, itemId: "", transferFromLocationId: "", transferToLocationId: "" });
  const [simResult, setSimResult] = useState(null);
  const [explain, setExplain] = useState({ itemId: "", locationId: "" });
  const [explanation, setExplanation] = useState(null);
  const [items, setItems] = useState([]);
  const [locations, setLocations] = useState([]);
  const [busy, setBusy] = useState(null);

  async function load() {
    setLoading(true); setError(null);
    try {
      const [a,s,w,p,h,acc,it,loc] = await Promise.all([
        api.getAging(), api.getSupplierIntelligence(), api.getWarrantyAnalysis(),
        api.getProcurementForecast(3), api.getHeatmap(), api.getForecastAccuracy(),
        api.getItems(), api.getLocations()
      ]);
      setAging(a); setSuppliers(s); setWarranty(w); setProcForecast(p); setHeatmap(h); setAccuracy(acc); setItems(it); setLocations(loc);
    } catch (e) { setError(e.message); } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  async function runSim() {
    setBusy('sim');
    try { setSimResult(await api.simulate({ ...sim, itemId: sim.itemId?Number(sim.itemId):null, transferFromLocationId: sim.transferFromLocationId?Number(sim.transferFromLocationId):null, transferToLocationId: sim.transferToLocationId?Number(sim.transferToLocationId):null })); }
    catch(e){ setError(e.message); } finally { setBusy(null); }
  }
  async function runExplain() {
    if (!explain.itemId || !explain.locationId) return;
    setBusy('explain');
    try { setExplanation(await api.getDecisionExplanation(explain.itemId, explain.locationId)); }
    catch(e){ setError(e.message); } finally { setBusy(null); }
  }
  async function snapshot() {
    setBusy('snap');
    try { await api.snapshotForecastAccuracy(); setAccuracy(await api.getForecastAccuracy()); }
    catch(e){ setError(e.message); } finally { setBusy(null); }
  }

  if (loading) return <LoadingState label="Loading intelligence modules..." />;
  if (error && !aging) return <ErrorState message={error} onRetry={load} />;

  const maxHeat = Math.max(1, ...(heatmap?.rows || []).map(r => r.qty_30d));

  return (
    <div className="page-stack">
      <div className="report-summary">
        <div className="report-summary-main">
          <div className="report-kicker">Analysis workspace</div>
          <h2 className="report-title">Reports that explain the decision</h2>
          <p className="report-copy">The modules below show why stock is moving, where demand is concentrating, and how confident the current forecast is.</p>
        </div>
        <div className="report-summary-stats">
          <div><span>Demand signal</span><strong>Consumption + jobs</strong></div>
          <div><span>Decision focus</span><strong>Transfer before purchase</strong></div>
          <div><span>Time horizons</span><strong>30 / 60 / 90 days</strong></div>
        </div>
      </div>

      <div className="metrics-grid metrics-grid-4">
        <MetricCard label="Projected procurement (30d)" value={formatCurrency(procForecast?.totalProjected || 0)} meta="From redistribution/procurement engine" tone="warn" />
        <MetricCard label="Pending PO value" value={formatCurrency(procForecast?.totalPending || 0)} meta="Recommended/approved/ordered" />
        <MetricCard label="Aged stock (90+ days)" value={formatCurrency(aging?.buckets?.find(b=>b.key==='90+')?.value || 0)} meta={`${formatNumber(aging?.buckets?.find(b=>b.key==='90+')?.units || 0)} units`} tone="warn" />
        <MetricCard label="Forecast snapshots" value={formatNumber(accuracy?.summary?.length || 0)} meta="Periods with stored forecast accuracy" />
      </div>

      <div className="grid-2">
      <Panel title="Demand heatmap" subtitle="Issue quantity by location and item (last 30 days). Use this to see where consumption concentrates.">
        <div className="table-wrap">
          <table className="table table-compact">
            <thead><tr><th>Location</th><th>Item</th><th>Category</th><th className="num">Issued (30d)</th><th>Intensity</th></tr></thead>
            <tbody>
              {(heatmap?.rows || []).slice(0,20).map((r,i) => (
                <tr key={i}>
                  <td>{r.location_name}</td>
                  <td><div className="cell-primary">{r.item_name}</div><div className="cell-secondary">{r.sku}</div></td>
                  <td>{r.category}</td>
                  <td className="num">{r.qty_30d}</td>
                  <td style={{minWidth:160}}><div className="progress-track"><div className="progress-fill progress-accent" style={{width:`${(r.qty_30d/maxHeat)*100}%`}} /></div></td>
                </tr>
              ))}
            </tbody>
          </table>
          {(!heatmap?.rows?.length) && <EmptyState title="No heatmap data" message="No issue movements found in the last 30 days." />}
        </div>
      </Panel>

        <Panel title="Stock ageing" subtitle="On-hand stock grouped by time since last receipt/issue. Ageing stock ties up working capital.">
          <div className="table-wrap">
            <table className="table"><thead><tr><th>Age bucket</th><th className="num">Units</th><th className="num">Value</th></tr></thead>
              <tbody>{(aging?.buckets||[]).map(b => <tr key={b.key}><td>{b.label}</td><td className="num">{formatNumber(b.units)}</td><td className="num">{formatCurrency(b.value)}</td></tr>)}</tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Warranty demand" subtitle="Open job parts demand by job type.">
          <div className="table-wrap">
            <table className="table"><thead><tr><th>Job type</th><th className="num">Jobs</th><th className="num">Parts required</th><th className="num">Est. cost</th></tr></thead>
              <tbody>{(warranty?.byType||[]).map(r => <tr key={r.job_type}><td>{r.job_type.replace('_',' ')}</td><td className="num">{r.jobs}</td><td className="num">{r.parts_required}</td><td className="num">{formatCurrency(r.est_cost)}</td></tr>)}</tbody>
            </table>
          </div>
        </Panel>
      </div>

      <Panel title="Supplier intelligence" subtitle="Lead times, reliability, and spend from purchase orders.">
        <div className="table-wrap">
          <table className="table"><thead><tr><th>Supplier</th><th className="num">Lead time</th><th className="num">Reliability</th><th className="num">POs</th><th className="num">Received</th><th className="num">Spend</th></tr></thead>
            <tbody>{(suppliers?.suppliers||[]).map(s => <tr key={s.id}><td><div className="cell-primary">{s.name}</div><div className="cell-secondary">{s.contact_name}</div></td><td className="num">{s.lead_time_days} days</td><td className="num">{Math.round(s.reliability_score*100)}%</td><td className="num">{s.po_count}</td><td className="num">{s.received_count}</td><td className="num">{formatCurrency(s.spend)}</td></tr>)}</tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Procurement forecast" subtitle="Projected spend from recommended purchases and pending purchase orders.">
        <div className="grid-2">
          <div>
            <h3 className="detail-heading">Projected by month</h3>
            <div className="table-wrap"><table className="table"><thead><tr><th>Month</th><th className="num">Projected cost</th></tr></thead>
              <tbody>{(procForecast?.projectedByMonth||[]).map(r=><tr key={r.month}><td>{r.month}</td><td className="num">{formatCurrency(r.cost)}</td></tr>)}</tbody>
            </table></div>
          </div>
          <div>
            <h3 className="detail-heading">Projected by supplier</h3>
            <div className="table-wrap"><table className="table"><thead><tr><th>Supplier</th><th className="num">Projected cost</th></tr></thead>
              <tbody>{(procForecast?.projectedBySupplier||[]).map(r=><tr key={r.supplier}><td>{r.supplier}</td><td className="num">{formatCurrency(r.cost)}</td></tr>)}</tbody>
            </table></div>
          </div>
        </div>
      </Panel>

      <Panel title="Scenario simulator" subtitle="Test demand and supply changes without altering live stock.">
        <div className="filters" style={{marginBottom:16}}>
          <label className="filter"><span>Demand multiplier</span><input type="number" step="0.1" min="0.5" max="3" value={sim.demandMultiplier} onChange={e=>setSim({...sim,demandMultiplier:Number(e.target.value)})} /></label>
          <label className="filter"><span>Supplier delay (days)</span><input type="number" min="0" max="60" value={sim.supplierDelayDays} onChange={e=>setSim({...sim,supplierDelayDays:Number(e.target.value)})} /></label>
          <label className="filter"><span>Extra jobs (selected item/location)</span><input type="number" min="0" max="100" value={sim.extraJobs} onChange={e=>setSim({...sim,extraJobs:Number(e.target.value)})} /></label>
          <label className="filter"><span>Transfer qty (simulate)</span><input type="number" min="0" max="100" value={sim.transferQty} onChange={e=>setSim({...sim,transferQty:Number(e.target.value)})} /></label>
        </div>
        <div className="filters" style={{marginBottom:16}}>
          <label className="filter"><span>Item</span><select value={sim.itemId} onChange={e=>setSim({...sim,itemId:e.target.value})}><option value="">(optional)</option>{items.map(i=><option key={i.id} value={i.id}>{i.sku} - {i.name}</option>)}</select></label>
          <label className="filter"><span>Transfer from</span><select value={sim.transferFromLocationId} onChange={e=>setSim({...sim,transferFromLocationId:e.target.value})}><option value="">(optional)</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
          <label className="filter"><span>Transfer to / extra-job location</span><select value={sim.transferToLocationId} onChange={e=>setSim({...sim,transferToLocationId:e.target.value})}><option value="">(optional)</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
          <button className="btn" onClick={runSim} disabled={busy==='sim'}>{busy==='sim'?'Running...':'Run simulation'}</button>
        </div>
        {simResult && (
          <div className="table-wrap">
            <div className="summary-strip" style={{marginBottom:12}}>
              <div className="summary-item"><span className="summary-label">Base shortage lines</span><span className="summary-value">{simResult.impact.baseShortageLines}</span></div>
              <div className="summary-item"><span className="summary-label">Simulated shortage lines</span><span className="summary-value">{simResult.impact.simulatedShortageLines}</span></div>
              <div className="summary-item"><span className="summary-label">Simulated units short</span><span className="summary-value danger-text">{simResult.impact.simulatedUnitsShort}</span></div>
            </div>
            <table className="table table-compact"><thead><tr><th>Location</th><th>Item</th><th className="num">Base req.</th><th className="num">Sim req.</th><th className="num">Sim avail.</th><th className="num">Sim shortage</th><th>Risk</th></tr></thead>
              <tbody>{simResult.adjustedRecommendations.slice(0,20).map((r,i)=><tr key={i}><td>{r.locationName}</td><td>{r.sku}</td><td className="num">{r.required30}</td><td className="num">{r.simulatedRequired30}</td><td className="num">{r.simulatedAvailable}</td><td className="num">{r.simulatedShortage}</td><td>{r.simulatedRisk}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Decision explanation" subtitle="Why the engine recommends transfer or procurement for an item and branch.">
        <div className="filters" style={{marginBottom:16}}>
          <label className="filter"><span>Item</span><select value={explain.itemId} onChange={e=>setExplain({...explain,itemId:e.target.value})}><option value="">Select item</option>{items.map(i=><option key={i.id} value={i.id}>{i.sku} - {i.name}</option>)}</select></label>
          <label className="filter"><span>Location</span><select value={explain.locationId} onChange={e=>setExplain({...explain,locationId:e.target.value})}><option value="">Select location</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
          <button className="btn btn-secondary" onClick={runExplain} disabled={busy==='explain'}>{busy==='explain'?'Checking...':'Explain decision'}</button>
        </div>
        {explanation && (
          <div className="notice notice-success" style={{display:'block'}}>
            <div style={{fontWeight:600, marginBottom:8}}>{explanation.found ? `Decision: ${explanation.decision}` : 'No action required'}</div>
            {explanation.found ? <ul style={{margin:0, paddingLeft:18}}>{explanation.reasons.map((r,i)=><li key={i} style={{marginBottom:6}}>{r}</li>)}</ul> : <div>{explanation.message}</div>}
          </div>
        )}
      </Panel>

      <Panel title="Forecast accuracy" subtitle="Saved forecast snapshots compared with actual issue movements." action={<button className="btn btn-secondary" onClick={snapshot} disabled={busy==='snap'}>{busy==='snap'?'Saving...':'Save snapshot'}</button>}>
        <div className="table-wrap">
          <table className="table"><thead><tr><th>Period</th><th className="num">Lines</th><th className="num">Forecast total</th><th className="num">Actual total</th><th className="num">Bias</th><th className="num">Accuracy</th></tr></thead>
            <tbody>{(accuracy?.summary||[]).map(r=><tr key={r.period}><td>{r.period}</td><td className="num">{r.lines}</td><td className="num">{r.forecastTotal}</td><td className="num">{r.actualTotal}</td><td className="num">{r.bias}</td><td className="num">{r.accuracyPct == null ? '—' : `${r.accuracyPct}%`}</td></tr>)}</tbody>
          </table>
          {(!accuracy?.summary?.length) && <EmptyState title="No snapshots yet" message="Click 'Save snapshot' to store current forecasts, then compare against actuals as movements accumulate." />}
        </div>
      </Panel>
    </div>
  );
}
