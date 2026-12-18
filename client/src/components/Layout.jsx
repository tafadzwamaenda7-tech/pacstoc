import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { api, getStoredUser, setStoredUser } from "../api.js";
import { useRole } from "../hooks/useRole.js";

const railItems = [
  { to: "/", label: "Overview", icon: "grid" },
  { to: "/inventory", label: "Inventory", icon: "box" },
  { to: "/forecasting", label: "Forecasting", icon: "chart" },
  { to: "/redistribution", label: "Redistribution", icon: "transfer" },
  { to: "/procurement", label: "Procurement", icon: "cart" },
  { to: "/intelligence", label: "Reports", icon: "brain" },
  { to: "/alerts", label: "Alerts", icon: "bell" }
];

const topNav = [
  { to: "/", label: "Overview" },
  { to: "/forecasting", label: "Forecasting" },
  { to: "/redistribution", label: "Redistribution" },
  { to: "/procurement", label: "Procurement" },
  { to: "/intelligence", label: "Reports" }
];

const quickLinks = [
  { to: "/inventory", label: "Search inventory", hint: "Stock by item and branch" },
  { to: "/forecasting", label: "Forecasting", hint: "Demand outlook and shortages" },
  { to: "/redistribution", label: "Redistribution", hint: "Transfer-first decisions" },
  { to: "/alerts", label: "Alerts", hint: "Risks needing attention" },
  { to: "/help", label: "Help & workflows", hint: "How the system works" }
];

const searchTypes = {
  item: { label: "Item", icon: "box" },
  location: { label: "Branch", icon: "grid" },
  alert: { label: "Alert", icon: "bell" },
  purchase_order: { label: "PO", icon: "cart" },
  transfer: { label: "Transfer", icon: "transfer" },
  job: { label: "Job", icon: "box" }
};

function Icon({ name, size = 18 }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true };
  switch (name) {
    case "grid": return <svg {...common}><rect x="3" y="3" width="7" height="7" rx="1.2"/><rect x="14" y="3" width="7" height="7" rx="1.2"/><rect x="14" y="14" width="7" height="7" rx="1.2"/><rect x="3" y="14" width="7" height="7" rx="1.2"/></svg>;
    case "chart": return <svg {...common}><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>;
    case "transfer": return <svg {...common}><path d="M7 7h14l-3-3"/><path d="M21 7l-3 3"/><path d="M17 17H3l3-3"/><path d="M3 17l3 3"/></svg>;
    case "cart": return <svg {...common}><circle cx="9" cy="20" r="1"/><circle cx="18" cy="20" r="1"/><path d="M2 3h3l2.2 11a1 1 0 0 0 1 .8h9.7a1 1 0 0 0 1-.7L20 7H6"/></svg>;
    case "box": return <svg {...common}><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3z"/><path d="M12 21v-9"/><path d="m20 7.5-8 4.5-8-4.5"/></svg>;
    case "bell": return <svg {...common}><path d="M6 8a6 6 0 1 1 12 0c0 7 3 7 3 7H3s3 0 3-7"/><path d="M10 19a2 2 0 0 0 4 0"/></svg>;
    case "brain": return <svg {...common}><path d="M9.5 2a3.5 3.5 0 0 0-3.2 5A3.5 3.5 0 0 0 4 13.5 3.5 3.5 0 0 0 7.5 20H10V4.5A2.5 2.5 0 0 0 9.5 2Z"/><path d="M14.5 2a3.5 3.5 0 0 1 3.2 5 3.5 3.5 0 0 1 2.3 6.5A3.5 3.5 0 0 1 16.5 20H14V4.5A2.5 2.5 0 0 1 14.5 2Z"/></svg>;
    case "settings": return <svg {...common}><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1 1 0 0 0 .2 1.8l.1.1a2 2 0 0 1-2.8 2.8l-.1-.1a1 1 0 0 0-1.8.2 1 1 0 0 0-.2.6V21a2 2 0 0 1-4 0v-.1a1 1 0 0 0-1.8-.2 1 1 0 0 0-1.8-.2l-.1.1a2 2 0 0 1-2.8-2.8l.1-.1a1 1 0 0 0-.2-1.8 1 1 0 0 0-.6-.2H3a2 2 0 0 1 0-4h.1a1 1 0 0 0 .2-1.8l-.1-.1a2 2 0 0 1 2.8-2.8l.1.1a1 1 0 0 0 1.8-.2 1 1 0 0 0 .2-.6V3a2 2 0 0 1 4 0v.1a1 1 0 0 0 1.8.2 1 1 0 0 0 1.8.2l.1-.1a2 2 0 0 1 2.8 2.8l-.1.1a1 1 0 0 0 .2 1.8 1 1 0 0 0 .6.2H21a2 2 0 0 1 0 4h-.1a1 1 0 0 0-.6.2Z"/></svg>;
    case "menu": return <svg {...common}><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/></svg>;
    case "close": return <svg {...common}><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>;
    case "search": return <svg {...common}><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>;
    case "help": return <svg {...common}><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.8 2.8 0 0 1 5 .8c0 1.8-2.5 2.2-2.5 4"/><circle cx="12" cy="17" r=".7" fill="currentColor" stroke="none"/></svg>;
    case "arrow": return <svg {...common}><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>;
    case "chevron": return <svg {...common}><path d="m6 9 6 6 6-6"/></svg>;
    default: return null;
  }
}

const pageMeta = {
  "/": { kicker: "Overview", title: "Welcome back, Stock Manager", subtitle: "Monitor inventory health, demand signals, and redistribution opportunities across every branch." },
  "/forecasting": { kicker: "Planning", title: "Demand forecasting", subtitle: "See where demand is rising, what stock will be needed, and when shortages are likely to appear." },
  "/redistribution": { kicker: "Network balancing", title: "Redistribution planner", subtitle: "Review surplus across branches and move stock before committing to a purchase." },
  "/procurement": { kicker: "Purchasing", title: "Procurement workspace", subtitle: "Approve purchase recommendations and track supplier orders only where the network cannot cover demand." },
  "/inventory": { kicker: "Stock control", title: "Inventory positions", subtitle: "Review on-hand stock, reservations, movement, and job-driven demand by location." },
  "/intelligence": { kicker: "Analysis", title: "Reports & intelligence", subtitle: "Understand stock ageing, demand concentration, forecast accuracy, and planning scenarios." },
  "/alerts": { kicker: "Monitoring", title: "Alerts & notifications", subtitle: "Track shortages, demand spikes, and operational actions that need attention." },
  "/settings": { kicker: "Configuration", title: "Planning settings", subtitle: "Set the rules the forecasting and redistribution engine uses for every recommendation." },
  "/help": { kicker: "Help", title: "How to use Stock Intelligence", subtitle: "Workflows, shortcuts, and guidance for the local demo." }
};

function formatTime(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

function shortMessage(value, max = 108) {
  const text = String(value || "");
  return text.length > max ? `${text.slice(0, max).trimEnd()}...` : text;
}

function getFocusable(container) {
  if (!container) return [];
  return Array.from(container.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'))
    .filter((el) => !el.disabled && el.offsetParent !== null);
}

export function Layout({ children, onRefresh, refreshing, lastUpdated }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifTab, setNotifTab] = useState("alerts");
  const [alerts, setAlerts] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [notifLoading, setNotifLoading] = useState(false);
  const [notifError, setNotifError] = useState(null);
  const [notifBusy, setNotifBusy] = useState(null);
  const [notifMessage, setNotifMessage] = useState(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [users, setUsers] = useState([]);
  const [usersError, setUsersError] = useState(null);

  const searchInputRef = useRef(null);
  const searchModalRef = useRef(null);
  const searchTriggerRef = useRef(null);
  const notificationsRef = useRef(null);
  const profileRef = useRef(null);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, isViewer } = useRole();
  const meta = pageMeta[location.pathname] || { kicker: "Workspace", title: "Stock Intelligence", subtitle: "Centralised multi-location inventory intelligence." };

  const loadNotifications = useCallback(async () => {
    setNotifLoading(true);
    setNotifError(null);
    try {
      const [alertData, logData] = await Promise.all([api.getAlerts("open"), api.getNotifications()]);
      setAlerts(Array.isArray(alertData) ? alertData : []);
      setNotifications(Array.isArray(logData) ? logData : []);
    } catch (e) {
      setNotifError(e.message || "Unable to load notifications");
    } finally {
      setNotifLoading(false);
    }
  }, []);

  const loadUsers = useCallback(async () => {
    try {
      const list = await api.getAuthUsers();
      if (Array.isArray(list) && list.length) {
        setUsers(list);
        setUsersError(null);
        const stored = getStoredUser();
        const match = list.find((u) => String(u.id) === String(stored.id));
        if (match) setStoredUser(match);
        else if (!stored.id || stored.id === "local-manager") setStoredUser(list.find((u) => u.role === "manager") || list[0]);
      }
    } catch (e) {
      // graceful fallback: keep local/default identity
      setUsersError(e.message || "Could not load users");
      if (!localStorage.getItem("pacstoc.userId")) {
        setStoredUser({ id: "local-manager", name: "Stock Manager", role: "manager", initials: "SM" });
      }
    }
  }, []);

  useEffect(() => { loadNotifications(); }, [loadNotifications, lastUpdated]);
  useEffect(() => { loadUsers(); }, [loadUsers]);

  useEffect(() => {
    setMobileOpen(false);
    setSearchOpen(false);
    setNotificationsOpen(false);
    setProfileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    function onKeyDown(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
        setNotificationsOpen(false);
        setProfileOpen(false);
        return;
      }
      if (e.key === "Escape") {
        setSearchOpen(false);
        setNotificationsOpen(false);
        setMobileOpen(false);
        setProfileOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!notificationsOpen) return undefined;
    function onMouseDown(e) { if (notificationsRef.current && !notificationsRef.current.contains(e.target)) setNotificationsOpen(false); }
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [notificationsOpen]);

  useEffect(() => {
    if (!profileOpen) return undefined;
    function onMouseDown(e) { if (profileRef.current && !profileRef.current.contains(e.target)) setProfileOpen(false); }
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [profileOpen]);

  useEffect(() => {
    if (!searchOpen) return undefined;
    const timer = setTimeout(() => searchInputRef.current?.focus(), 30);
    return () => clearTimeout(timer);
  }, [searchOpen]);

  // Restore focus to search trigger when modal closes
  const prevSearchOpen = useRef(false);
  useEffect(() => {
    if (prevSearchOpen.current && !searchOpen) searchTriggerRef.current?.focus();
    prevSearchOpen.current = searchOpen;
  }, [searchOpen]);

  useEffect(() => {
    const q = searchQuery.trim();
    setActiveIndex(0);
    if (!q) {
      setSearchResults([]);
      setSearchError(null);
      setSearchLoading(false);
      return undefined;
    }
    let active = true;
    setSearchLoading(true);
    const timer = setTimeout(() => {
      api.search(q)
        .then((res) => {
          if (!active) return;
          setSearchResults(Array.isArray(res?.results) ? res.results : []);
          setSearchError(null);
        })
        .catch((e) => {
          if (!active) return;
          setSearchResults([]);
          setSearchError(e.message || "Search failed");
        })
        .finally(() => { if (active) setSearchLoading(false); });
    }, 220);
    return () => { active = false; clearTimeout(timer); };
  }, [searchQuery]);

  const unreadCount = useMemo(() => alerts.filter((a) => a.status === "open").length, [alerts]);
  const shownResults = useMemo(() => searchResults.slice(0, 12), [searchResults]);

  function openResult(result) {
    if (!result?.href) return;
    navigate(result.href);
    setSearchOpen(false);
    setSearchQuery("");
    setSearchResults([]);
  }

  function onSearchKeyDown(e) {
    // Focus trap inside modal
    if (e.key === "Tab" && searchModalRef.current) {
      const focusable = getFocusable(searchModalRef.current);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); return; }
      if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); return; }
    }
    if (!shownResults.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % shownResults.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + shownResults.length) % shownResults.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      openResult(shownResults[activeIndex] || shownResults[0]);
    }
  }

  async function updateAlert(id, action) {
    if (isViewer) return;
    setNotifBusy(`${action}-${id}`);
    setNotifMessage(null);
    try {
      if (action === "ack") await api.acknowledgeAlert(id);
      else await api.resolveAlert(id);
      setNotifMessage({ type: "success", text: action === "ack" ? "Alert acknowledged." : "Alert resolved." });
      await loadNotifications();
    } catch (e) {
      setNotifMessage({ type: "error", text: e.message || "Action failed" });
    } finally {
      setNotifBusy(null);
    }
  }

  function handleUserSwitch(u) {
    setStoredUser(u);
    setProfileOpen(false);
    // Let the app refresh; calling onRefresh ensures data reloads with new header context.
    if (onRefresh) onRefresh();
  }

  const initials = (user?.name || "Stock Manager").split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join("") || "SM";

  return (
    <div className="app-frame">
      <div className={`rail-overlay ${mobileOpen ? "open" : ""}`} onClick={() => setMobileOpen(false)} />
      <div className="app-canvas">
        <aside className={`rail ${mobileOpen ? "open" : ""}`}>
          <div className="rail-brand">
            <img src="/images/newlogo.jpeg" alt="First Pack Services" className="rail-logo" />
            <button className="mobile-close rail-close" onClick={() => setMobileOpen(false)} aria-label="Close menu">
              <Icon name="close" />
            </button>
          </div>
          <nav className="rail-nav" aria-label="Primary">
            {railItems.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.to === "/"} className={({ isActive }) => `rail-link ${isActive ? "active" : ""}`} title={item.label}>
                <span className="rail-icon"><Icon name={item.icon} size={20} /></span>
                <span className="rail-label">{item.label}</span>
              </NavLink>
            ))}
          </nav>
          <div className="rail-bottom">
            <NavLink to="/settings" className={({ isActive }) => `rail-link ${isActive ? "active" : ""}`} title="Settings">
              <span className="rail-icon"><Icon name="settings" size={20} /></span>
              <span className="rail-label">Settings</span>
            </NavLink>
            <NavLink to="/help" className={({ isActive }) => `rail-link ${isActive ? "active" : ""}`} title="Help">
              <span className="rail-icon"><Icon name="help" size={20} /></span>
              <span className="rail-label">Help</span>
            </NavLink>
          </div>
        </aside>

        <div className="workspace">
          <header className="app-header">
            <div className="app-header-left">
              <button className="mobile-nav-toggle" onClick={() => setMobileOpen(true)} aria-label="Open menu">
                <Icon name="menu" />
              </button>
              <div className="app-brand">
                <span className="app-brand-name">First Pack</span>
                <span className="app-brand-divider" />
                <span className="app-brand-product">Stock Intelligence</span>
              </div>
            </div>

            <nav className="top-nav" aria-label="Sections">
              {topNav.map((item) => (
                <NavLink key={item.to} to={item.to} end={item.to === "/"} className={({ isActive }) => `top-nav-link ${isActive ? "active" : ""}`}>
                  {item.label}
                </NavLink>
              ))}
            </nav>

            <div className="app-header-right">
              <button
                ref={searchTriggerRef}
                className={`icon-btn ${searchOpen ? "active" : ""}`}
                onClick={() => { setSearchOpen(true); setNotificationsOpen(false); setProfileOpen(false); }}
                aria-label="Open search"
                aria-expanded={searchOpen}
                aria-haspopup="dialog"
                title="Search (Ctrl + K)"
              >
                <Icon name="search" size={18} />
              </button>
              <div className="notif-wrap" ref={notificationsRef}>
                <button
                  className={`icon-btn notification-btn ${unreadCount > 0 ? "has-unread" : ""}`}
                  onClick={() => { setNotificationsOpen((v) => !v); setSearchOpen(false); setProfileOpen(false); }}
                  aria-label="Open notifications"
                  aria-expanded={notificationsOpen}
                  aria-haspopup="dialog"
                  title="Notifications"
                >
                  <Icon name="bell" size={18} />
                  {unreadCount > 0 ? <span className="notif-count">{unreadCount > 9 ? "9+" : unreadCount}</span> : null}
                </button>

                {notificationsOpen && (
                  <div className="notif-panel" role="dialog" aria-label="Notifications">
                    <div className="notif-head">
                      <div>
                        <div className="notif-title">Notifications</div>
                        <div className="notif-sub">{isViewer ? "Read-only viewer" : `${unreadCount} open ${unreadCount === 1 ? "alert" : "alerts"}`}</div>
                      </div>
                      <button className="icon-btn icon-btn-small" onClick={() => setNotificationsOpen(false)} aria-label="Close notifications">
                        <Icon name="close" size={16} />
                      </button>
                    </div>

                    <div className="sr-only" aria-live="polite" aria-atomic="true">{notifMessage ? notifMessage.text : ""}</div>
                    {notifMessage ? <div className={`notif-message notif-message-${notifMessage.type}`} role="status">{notifMessage.text}</div> : null}

                    <div className="notif-tabs" role="tablist" aria-label="Notification type">
                      <button role="tab" aria-selected={notifTab === "alerts"} className={`notif-tab ${notifTab === "alerts" ? "active" : ""}`} onClick={() => setNotifTab("alerts")}>Alerts</button>
                      <button role="tab" aria-selected={notifTab === "activity"} className={`notif-tab ${notifTab === "activity" ? "active" : ""}`} onClick={() => setNotifTab("activity")}>Activity</button>
                    </div>

                    <div className="notif-list">
                      {notifLoading ? <div className="notif-empty">Loading...</div> : null}
                      {notifError ? <div className="notif-empty notif-error">{notifError}</div> : null}

                      {!notifLoading && !notifError && notifTab === "alerts" && alerts.length === 0 ? (
                        <div className="notif-empty">No open alerts. Your active risks will appear here.</div>
                      ) : null}
                      {!notifLoading && !notifError && notifTab === "alerts" && alerts.slice(0, 6).map((a) => (
                        <div className="notif-item" key={a.id}>
                          <div className="notif-item-top">
                            <span className={`severity-dot severity-${a.severity}`} />
                            <button className="notif-item-title" onClick={() => { navigate(`/alerts?alert=${a.id}`); setNotificationsOpen(false); }}>
                              {a.title}
                            </button>
                            <span className="notif-time">{formatTime(a.created_at)}</span>
                          </div>
                          <div className="notif-item-message">{shortMessage(a.message)}</div>
                          <div className="notif-item-actions">
                            <span className="notif-type">{String(a.type || "").replace(/_/g, " ")}</span>
                            {a.status === "open" ? (
                              <>
                                <button disabled={isViewer || notifBusy === `ack-${a.id}`} title={isViewer ? "Read-only mode: switch to a manager or controller to act" : undefined} aria-label={`Acknowledge ${a.title}`} onClick={() => updateAlert(a.id, "ack")}>Acknowledge</button>
                                <button disabled={isViewer || notifBusy === `resolve-${a.id}`} title={isViewer ? "Read-only mode: switch to a manager or controller to act" : undefined} aria-label={`Resolve ${a.title}`} onClick={() => updateAlert(a.id, "resolve")}>Resolve</button>
                              </>
                            ) : <span className="notif-status">{a.status}</span>}
                          </div>
                        </div>
                      ))}

                      {!notifLoading && !notifError && notifTab === "activity" && notifications.length === 0 ? (
                        <div className="notif-empty">No notification activity recorded yet.</div>
                      ) : null}
                      {!notifLoading && !notifError && notifTab === "activity" && notifications.slice(0, 6).map((n) => (
                        <div className="notif-item" key={n.id}>
                          <div className="notif-item-top">
                            <span className={`channel-pill channel-${n.channel}`}>{n.channel}</span>
                            <span className="notif-item-title static">{shortMessage(n.alert_title || n.alert_type || "Notification", 72)}</span>
                            <span className="notif-time">{formatTime(n.created_at)}</span>
                          </div>
                          <div className="notif-item-message">{shortMessage(n.recipient || "")} - {n.status}</div>
                        </div>
                      ))}
                    </div>

                    <button className="notif-footer" onClick={() => { navigate("/alerts"); setNotificationsOpen(false); }}>
                      View all alerts <Icon name="arrow" size={16} />
                    </button>
                  </div>
                )}
              </div>

              <div className="profile-wrap" ref={profileRef}>
                <button className="profile-chip profile-chip-btn" onClick={() => { setProfileOpen((v) => !v); setNotificationsOpen(false); setSearchOpen(false); }} aria-haspopup="menu" aria-expanded={profileOpen} aria-label={`Signed in as ${user?.name || 'user'}. Switch user.`} title="Switch demo user">
                  <div className="profile-avatar">{initials}</div>
                  <div className="profile-meta">
                    <span className="profile-name">{user?.name || "Stock Manager"}</span>
                    <span className="profile-role-chip">{user?.role || "manager"}</span>
                  </div>
                  <span className="profile-caret"><Icon name="chevron" size={14} /></span>
                </button>
                {profileOpen && (
                  <div className="profile-menu" role="menu" aria-label="Switch demo user">
                    <div className="profile-menu-head">
                      <div className="profile-menu-title">Active user</div>
                      <div className="profile-menu-sub">{usersError ? "Demo identity (backend users unavailable)" : "Choose a demo identity"}</div>
                    </div>
                    <div className="profile-menu-list">
                      {(users.length ? users : [user]).filter(Boolean).map((u) => (
                        <button key={u.id} role="menuitemradio" aria-checked={String(u.id) === String(user?.id)} className={`profile-menu-item ${String(u.id) === String(user?.id) ? "active" : ""}`} onClick={() => handleUserSwitch(u)}>
                          <span className="profile-menu-avatar">{(u.name || "U").split(/\s+/).filter(Boolean).slice(0,2).map(p=>p[0].toUpperCase()).join("")}</span>
                          <span className="profile-menu-copy">
                            <span className="profile-menu-name">{u.name}</span>
                            <span className="profile-menu-role">{u.role}</span>
                          </span>
                          {String(u.id) === String(user?.id) ? <span className="profile-menu-check" aria-hidden="true">Active</span> : null}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </header>

          <main className="workspace-main">
            <div className="page-heading">
              <div className="page-heading-copy">
                <div className="page-kicker">{meta.kicker}</div>
                <h1 className="page-title">{meta.title}</h1>
                <p className="page-subtitle">{meta.subtitle}</p>
                {isViewer ? <div className="read-only-notice" role="status">Read-only mode: you are signed in as a viewer. Actions that change data are disabled.</div> : null}
              </div>
              <div className="page-heading-actions">
                <div className="heading-meta">
                  <span className="heading-meta-label">Last updated</span>
                  <span className="heading-meta-value">{lastUpdated || "-"}</span>
                </div>
                <button className="btn btn-primary" onClick={onRefresh} disabled={refreshing}>
                  {refreshing ? "Refreshing..." : "Refresh data"}
                </button>
              </div>
            </div>
            <div className="page-content">{children}</div>
          </main>
        </div>
      </div>

      {searchOpen && (
        <div className="search-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) setSearchOpen(false); }}>
          <div className="search-modal" role="dialog" aria-label="Global search" aria-modal="true" ref={searchModalRef} onKeyDown={onSearchKeyDown}>
            <div className="search-input-row">
              <Icon name="search" size={20} />
              <input
                ref={searchInputRef}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search items, branches, jobs, alerts, POs..."
                aria-label="Search"
              />
              <button className="search-close" onClick={() => setSearchOpen(false)} aria-label="Close search">
                <Icon name="close" size={16} />
              </button>
            </div>

            <div className="search-meta">
              {searchQuery.trim() ? (
                <span aria-live="polite" aria-atomic="true">{searchLoading ? "Searching..." : `${shownResults.length} result${shownResults.length === 1 ? "" : "s"}`}</span>
              ) : <span>Quick links</span>}
              <span className="search-shortcut">Ctrl + K</span>
            </div>

            <div className="search-results">
              {searchError ? <div className="search-empty search-error">{searchError}</div> : null}
              {!searchQuery.trim() && quickLinks.map((item) => (
                <button className="search-result" key={item.to} onClick={() => { navigate(item.to); setSearchOpen(false); }}>
                  <span className="search-result-icon"><Icon name="arrow" size={16} /></span>
                  <span className="search-result-copy">
                    <span className="search-result-title">{item.label}</span>
                    <span className="search-result-sub">{item.hint}</span>
                  </span>
                </button>
              ))}
              {searchQuery.trim() && !searchLoading && !searchError && shownResults.length === 0 ? (
                <div className="search-empty">No matches found. Try a SKU, branch code, job number, or PO number.</div>
              ) : null}
              {shownResults.map((result, index) => {
                const type = searchTypes[result.type] || { label: result.type, icon: "box" };
                return (
                  <button
                    className={`search-result ${activeIndex === index ? "active" : ""}`}
                    key={result.id}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => openResult(result)}
                  >
                    <span className="search-result-icon"><Icon name={type.icon} size={17} /></span>
                    <span className="search-result-copy">
                      <span className="search-result-title">{result.title}</span>
                      <span className="search-result-sub">{result.subtitle}</span>
                    </span>
                    <span className="search-result-side">
                      <span className="search-type">{type.label}</span>
                      <span className="search-result-meta">{result.meta}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="search-footer">
              <span><kbd>Up</kbd><kbd>Down</kbd> Navigate</span>
              <span><kbd>Enter</kbd> Open</span>
              <span><kbd>Esc</kbd> Close</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

