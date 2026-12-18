export function formatCurrency(value, currency = "USD") {
  const n = Number(value || 0);
  return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(n);
}

export function formatNumber(value) {
  return new Intl.NumberFormat("en-US").format(Number(value || 0));
}

export function formatDate(iso) {
  if (!iso) return "-";
  const d = new Date(iso.length <= 10 ? iso + "T00:00:00" : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function relativeRiskLabel(risk) {
  const map = { stockout: "Stockout risk", low: "Low stock", watch: "Watch", ok: "Healthy" };
  return map[risk] || risk;
}

export function statusTone(status) {
  const s = (status || "").toLowerCase();
  if (["stockout","critical","emergency_procurement","cancelled","dead"].includes(s)) return "danger";
  if (["low","warning","waiting_parts","slow","recommended"].includes(s)) return "warn";
  if (["ok","healthy","completed","received","resolved","approved","in_transit","open"].includes(s)) return "good";
  if (["rising","in_progress","ordered"].includes(s)) return "accent";
  return "neutral";
}

export function monthShort(ym) {
  if (!ym) return "";
  const [y,m] = ym.split("-");
  const names = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return `${names[Number(m)-1]} ${String(y).slice(2)}`;
}
