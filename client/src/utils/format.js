export function formatNumber(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "0";
  return value.toLocaleString();
}

export function formatDuration(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "0 ms";
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${Math.round(ms * 100) / 100} ms`;
}

export function formatPercent(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "0%";
  return `${value.toFixed(2)}%`;
}

export function formatDateTime(isoString) {
  if (!isoString) return "—";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
}

export function formatShortTime(isoString, range = "24h") {
  if (!isoString) return "";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";

  if (range === "7d") {
    return date.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit"
    });
  }

  return date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit"
  });
}

export function getStatusTone(statusCode) {
  if (statusCode >= 500) return "bg-rose-50 text-rose-700 border-rose-200";
  if (statusCode >= 400) return "bg-amber-50 text-amber-700 border-amber-200";
  if (statusCode >= 300) return "bg-sky-50 text-sky-700 border-sky-200";
  if (statusCode >= 200) return "bg-emerald-50 text-emerald-700 border-emerald-200";
  return "bg-slate-100 text-slate-700 border-slate-200";
}

export function getMethodTone(method) {
  switch ((method || "").toUpperCase()) {
    case "GET":
      return "bg-sky-50 text-sky-700 border-sky-200";
    case "POST":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "PUT":
    case "PATCH":
      return "bg-amber-50 text-amber-700 border-amber-200";
    case "DELETE":
      return "bg-rose-50 text-rose-700 border-rose-200";
    default:
      return "bg-slate-100 text-slate-700 border-slate-200";
  }
}

export function buildSdkSnippet(apiBaseUrl, serviceName = "my-express-service") {
  const origin =
    apiBaseUrl && apiBaseUrl.startsWith("http")
      ? apiBaseUrl.replace(/\/api\/v1\/?$/, "")
      : "http://localhost:4000";

  return `import express from "express";
import { createTraceOps } from "@traceops/sdk";

const app = express();

const monitor = createTraceOps({
  apiKey: process.env.TRACEOPS_API_KEY,
  serviceName: "${serviceName}",
  endpoint: "${origin}/api/v1/ingest",
  batchSize: 20,
  flushInterval: 5000,
  ignorePaths: ["/health"]
});

app.use(monitor.middleware);

// Your routes here
app.get("/api/hello", (_req, res) => {
  res.json({ ok: true });
});

const server = app.listen(5001);

process.on("SIGTERM", () => {
  server.close(async () => {
    await monitor.shutdown();
    process.exit(0);
  });
});`;
}
