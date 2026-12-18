import React from "react";

export function StatusBadge({ tone = "neutral", children }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function MetricCard({ label, value, meta, tone = "default" }) {
  return (
    <div className={`metric-card metric-${tone}`}>
      <div className="metric-label">{label}</div>
      <div className="metric-value">{value}</div>
      {meta ? <div className="metric-meta">{meta}</div> : null}
    </div>
  );
}

export function Panel({ title, subtitle, action, children, className = "", bodyClassName = "" }) {
  return (
    <section className={`panel ${className}`.trim()}>
      {(title || subtitle || action) && (
        <div className="panel-header">
          <div className="panel-heading">
            {title ? <h2 className="panel-title">{title}</h2> : null}
            {subtitle ? <p className="panel-subtitle">{subtitle}</p> : null}
          </div>
          {action ? <div className="panel-action">{action}</div> : null}
        </div>
      )}
      <div className={`panel-body ${bodyClassName}`.trim()}>{children}</div>
    </section>
  );
}

export function EmptyState({ title, message }) {
  return (
    <div className="empty-state">
      <div className="empty-title">{title}</div>
      <div className="empty-message">{message}</div>
    </div>
  );
}

export function LoadingState({ label = "Loading data..." }) {
  return <div className="loading-state"><span className="spinner" />{label}</div>;
}

export function ErrorState({ message, onRetry }) {
  return (
    <div className="error-state">
      <div className="error-title">Unable to load data</div>
      <div className="error-message">{message}</div>
      {onRetry ? <button className="btn btn-secondary" onClick={onRetry}>Retry</button> : null}
    </div>
  );
}

export function ProgressBar({ value, max, tone = "accent" }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="progress-track" aria-label="progress">
      <div className={`progress-fill progress-${tone}`} style={{ width: `${pct}%` }} />
    </div>
  );
}
