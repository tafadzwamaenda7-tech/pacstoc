export function toISODate(date = new Date()) {
  const d = new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDays(dateStr, days) {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function monthKey(dateStr) {
  return dateStr.slice(0, 7);
}

export function monthLabel(key) {
  const [y, m] = key.split("-").map(Number);
  const names = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return `${names[m - 1]} ${y}`;
}

export function monthsBack(n, from = new Date()) {
  const keys = [];
  const d = new Date(Date.UTC(from.getFullYear(), from.getMonth(), 1));
  for (let i = n - 1; i >= 0; i--) {
    const dt = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    keys.push(dt.toISOString().slice(0, 7));
  }
  return keys;
}

export function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

export function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function safeDiv(a, b) {
  return b === 0 ? 0 : a / b;
}
