import React, { useCallback, useEffect, useState } from "react";
import { Routes, Route, useLocation } from "react-router-dom";
import { api } from "./api.js";
import { Layout } from "./components/Layout.jsx";
import DashboardPage from "./pages/DashboardPage.jsx";
import ForecastPage from "./pages/ForecastPage.jsx";
import RedistributionPage from "./pages/RedistributionPage.jsx";
import ProcurementPage from "./pages/ProcurementPage.jsx";
import InventoryPage from "./pages/InventoryPage.jsx";
import AlertsPage from "./pages/AlertsPage.jsx";
import IntelligencePage from "./pages/IntelligencePage.jsx";
import SettingsPage from "./pages/SettingsPage.jsx";
import HelpPage from "./pages/HelpPage.jsx";

function useAsync(asyncFn, deps) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const run = useCallback(async (...args) => {
    setLoading(true);
    setError(null);
    try {
      const res = await asyncFn(...args);
      setData(res);
      return res;
    } catch (e) {
      setError(e.message || "Failed to load");
      throw e;
    } finally {
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { data, loading, error, run, setData };
}

export default function App() {
  const location = useLocation();
  const [lastUpdated, setLastUpdated] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  // Shared/reference data
  const locations = useAsync(() => api.getLocations(), []);
  const suppliers = useAsync(() => api.getSuppliers(), []);

  // Dashboard
  const overview = useAsync((months = 3) => api.getOverview(months), []);

  // Forecast
  const [forecastFilters, setForecastFilters] = useState({ months: 3, locationId: null });
  const forecast = useAsync((f) => api.getForecast(f), []);

  // Redistribution
  const plan = useAsync((months = 3) => api.getRedistributionPlan(months), []);

  // Procurement
  const pos = useAsync(() => api.getPurchaseOrders(), []);
  const transfers = useAsync(() => api.getTransfers(), []);

  // Inventory
  const stock = useAsync(() => api.getStock(), []);
  const jobs = useAsync(() => api.getJobs(), []);
  const performance = useAsync(() => api.getPerformance(6), []);

  // Alerts
  const alerts = useAsync((status = "open") => api.getAlerts(status), []);
  const notifications = useAsync(() => api.getNotifications(), []);

  const loadForRoute = useCallback(async (path, opts = {}) => {
    const tasks = [locations.run(), suppliers.run()];
    if (path === "/") tasks.push(overview.run(3));
    if (path === "/forecasting") tasks.push(forecast.run(opts.forecastFilters || forecastFilters));
    if (path === "/redistribution") tasks.push(plan.run(3));
    if (path === "/procurement") tasks.push(pos.run(), transfers.run());
    if (path === "/inventory") tasks.push(stock.run(), jobs.run(), performance.run());
    if (path === "/alerts") tasks.push(alerts.run(opts.alertStatus || "open"), notifications.run());
    await Promise.allSettled(tasks);
    setLastUpdated(new Date().toLocaleString("en-GB", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "short", year: "numeric" }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forecastFilters]);

  useEffect(() => { loadForRoute(location.pathname); }, [location.pathname, loadForRoute]);

  // When forecast filters change while on forecast page
  useEffect(() => {
    if (location.pathname === "/forecasting") {
      forecast.run(forecastFilters).catch(() => {});
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forecastFilters]);

  async function refresh() {
    setRefreshing(true);
    try { await loadForRoute(location.pathname, { forecastFilters }); } finally { setRefreshing(false); }
  }

  async function handlePlanActionDone() {
    await Promise.allSettled([plan.run(3), pos.run(), transfers.run(), overview.run(3)]);
    setLastUpdated(new Date().toLocaleString("en-GB", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "short", year: "numeric" }));
  }

  async function handleAlertsActionDone(status = "open") {
    await Promise.allSettled([alerts.run(status), notifications.run(), overview.run(3)]);
    setLastUpdated(new Date().toLocaleString("en-GB", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "short", year: "numeric" }));
  }

  return (
    <Layout onRefresh={refresh} refreshing={refreshing} lastUpdated={lastUpdated}>
      <Routes>
        <Route path="/" element={<DashboardPage data={overview.data} loading={overview.loading} error={overview.error} onRetry={() => overview.run(3)} />} />
        <Route path="/forecasting" element={<ForecastPage data={forecast.data} locations={locations.data || []} loading={forecast.loading} error={forecast.error} onRetry={() => forecast.run(forecastFilters)} filters={forecastFilters} onFilterChange={setForecastFilters} />} />
        <Route path="/redistribution" element={<RedistributionPage data={plan.data} loading={plan.loading} error={plan.error} onRetry={() => plan.run(3)} onActionDone={handlePlanActionDone} />} />
        <Route path="/procurement" element={<ProcurementPage purchaseOrders={pos.data} transfers={transfers.data} suppliers={suppliers.data} loading={pos.loading || transfers.loading} error={pos.error || transfers.error} onRetry={() => { pos.run(); transfers.run(); }} onActionDone={handlePlanActionDone} />} />
        <Route path="/inventory" element={<InventoryPage stock={stock.data} locations={locations.data || []} jobs={jobs.data} performance={performance.data} loading={stock.loading} error={stock.error} onRetry={() => { stock.run(); jobs.run(); performance.run(); }} />} />
        <Route path="/intelligence" element={<IntelligencePage />} />
        <Route path="/alerts" element={<AlertsPage alerts={alerts.data} notifications={notifications.data} loading={alerts.loading} error={alerts.error} onRetry={() => { alerts.run("open"); notifications.run(); }} onActionDone={handleAlertsActionDone} />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/help" element={<HelpPage />} />
      </Routes>
    </Layout>
  );
}
