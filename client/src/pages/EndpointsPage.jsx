import { useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { AppShell } from "../components/layout/AppShell.jsx";
import { fetchEndpointsRequest } from "../api/analytics.api.js";
import { useAsyncData } from "../hooks/useAsyncData.js";
import { DataTable } from "../components/common/DataTable.jsx";
import { MethodBadge } from "../components/common/StatusBadge.jsx";
import { TimeRangeSelector } from "../components/common/TimeRangeSelector.jsx";
import { LoadingSpinner } from "../components/common/LoadingSpinner.jsx";
import { ErrorState } from "../components/common/ErrorState.jsx";
import { formatDuration, formatDateTime, formatPercent, formatNumber } from "../utils/format.js";

export function EndpointsPage() {
  const { projectId } = useParams();
  const [searchParams] = useSearchParams();
  const service = searchParams.get("service") || "";
  const [range, setRange] = useState("24h");
  const [method, setMethod] = useState("");
  const [sortBy, setSortBy] = useState("avgLatencyMs");
  const [order, setOrder] = useState("desc");

  const { data, loading, error, reload } = useAsyncData(
    () => fetchEndpointsRequest(projectId, { range, service, method, sortBy, order, limit: 100 }),
    [projectId, range, service, method, sortBy, order]
  );

  const columns = [
    {
      key: "method",
      label: "Method",
      render: (row) => <MethodBadge method={row.method} />
    },
    {
      key: "route",
      label: "Endpoint",
      cellClassName: "font-mono text-xs text-slate-900"
    },
    {
      key: "totalRequests",
      label: "Requests",
      cellClassName: "tabular-nums",
      render: (row) => formatNumber(row.totalRequests)
    },
    {
      key: "avgLatencyMs",
      label: "Avg Latency",
      cellClassName: "tabular-nums",
      render: (row) => formatDuration(row.avgLatencyMs)
    },
    {
      key: "p95LatencyMs",
      label: "P95 Latency",
      cellClassName: "tabular-nums font-medium",
      render: (row) => formatDuration(row.p95LatencyMs)
    },
    {
      key: "serverErrors",
      label: "5xx Count",
      cellClassName: "tabular-nums",
      render: (row) => (
        <span className={row.serverErrors > 0 ? "text-rose-600 font-medium" : "text-slate-600"}>
          {formatNumber(row.serverErrors)}
        </span>
      )
    },
    {
      key: "serverErrorRate",
      label: "5xx Rate",
      cellClassName: "tabular-nums",
      render: (row) => (
        <span className={row.serverErrorRate > 0 ? "text-rose-600 font-medium" : "text-slate-600"}>
          {formatPercent(row.serverErrorRate)}
        </span>
      )
    },
    {
      key: "lastSeenAt",
      label: "Last Observed",
      cellClassName: "text-xs text-slate-500",
      render: (row) => formatDateTime(row.lastSeenAt)
    }
  ];

  return (
    <AppShell
      title="Endpoint Analytics"
      subtitle="Identify slow, frequently failing, and high-traffic endpoints"
      actions={<TimeRangeSelector value={range} onChange={setRange} />}
    >
      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <select
          aria-label="Filter by HTTP method"
          value={method}
          onChange={(e) => setMethod(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700"
        >
          <option value="">All methods</option>
          {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>

        <select
          aria-label="Sort endpoints"
          value={`${sortBy}:${order}`}
          onChange={(e) => {
            const [nextSort, nextOrder] = e.target.value.split(":");
            setSortBy(nextSort);
            setOrder(nextOrder);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700"
        >
          <option value="avgLatencyMs:desc">Slowest (Avg Latency)</option>
          <option value="p95LatencyMs:desc">Slowest (P95 Latency)</option>
          <option value="serverErrorRate:desc">Highest 5xx Error Rate</option>
          <option value="serverErrors:desc">Most 5xx Errors</option>
          <option value="totalRequests:desc">Most Accessed</option>
          <option value="lastSeenAt:desc">Most Recently Observed</option>
        </select>
      </div>

      {loading && <LoadingSpinner label="Loading endpoint analytics..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}
      {!loading && !error && data && (
        <DataTable
          columns={columns}
          rows={data.endpoints}
          getRowKey={(row) => `${row.method}:${row.route}`}
          emptyText="No endpoint metrics available for this time range."
        />
      )}
    </AppShell>
  );
}
