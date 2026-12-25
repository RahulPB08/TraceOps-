export const METRIC_OPTIONS = [
  { value: "server_error_rate", label: "Server Error Rate", unit: "%" },
  { value: "avg_latency", label: "Average Latency", unit: "ms" },
  { value: "p95_latency", label: "P95 Latency", unit: "ms" },
  { value: "server_error_count", label: "Server Error Count", unit: "errors" },
  { value: "request_count", label: "Request Count", unit: "req" }
];

export const OPERATOR_OPTIONS = [
  { value: "gt", label: "Greater than (>)", symbol: ">" },
  { value: "gte", label: "Greater than or equal (>=)", symbol: ">=" },
  { value: "lt", label: "Less than (<)", symbol: "<" },
  { value: "lte", label: "Less than or equal (<=)", symbol: "<=" }
];

export function getMetricMeta(metric) {
  return (
    METRIC_OPTIONS.find((m) => m.value === metric) || { value: metric, label: metric, unit: "" }
  );
}

export function getOperatorSymbol(operator) {
  return OPERATOR_OPTIONS.find((o) => o.value === operator)?.symbol || operator;
}

export function formatMetricValue(value, metric) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const { unit } = getMetricMeta(metric);
  if (unit === "%") return `${value.toFixed(2)}%`;
  if (unit === "ms") return `${Math.round(value * 100) / 100} ms`;
  return String(value);
}

export function getIncidentStatusTone(status) {
  if (status === "open") return "bg-rose-50 text-rose-700 border-rose-200";
  if (status === "acknowledged") return "bg-amber-50 text-amber-700 border-amber-200";
  return "bg-emerald-50 text-emerald-700 border-emerald-200";
}

export function getSeverityTone(severity) {
  return severity === "critical"
    ? "bg-rose-100 text-rose-800 border-rose-300"
    : "bg-amber-50 text-amber-800 border-amber-200";
}
