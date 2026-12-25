import { useState, useEffect } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { Search, GitBranch } from "lucide-react";
import { AppShell } from "../components/layout/AppShell.jsx";
import { fetchTracesRequest, fetchOverviewRequest } from "../api/analytics.api.js";
import { useAsyncData } from "../hooks/useAsyncData.js";
import { DataTable } from "../components/common/DataTable.jsx";
import { MethodBadge, StatusBadge } from "../components/common/StatusBadge.jsx";
import { TimeRangeSelector } from "../components/common/TimeRangeSelector.jsx";
import { Pagination } from "../components/common/Pagination.jsx";
import { LoadingSpinner } from "../components/common/LoadingSpinner.jsx";
import { ErrorState } from "../components/common/ErrorState.jsx";
import { EmptyState } from "../components/common/EmptyState.jsx";
import { formatDuration, formatDateTime } from "../utils/format.js";

export function TracesPage() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [range, setRange] = useState("24h");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [service, setService] = useState(() => searchParams.get("service") || "");
  const [failed, setFailed] = useState("");
  const [minDurationMs, setMinDurationMs] = useState("");
  const [sortBy, setSortBy] = useState("startedAt");
  const [order, setOrder] = useState("desc");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const { data: overviewData } = useAsyncData(
    () => fetchOverviewRequest(projectId, { range }),
    [projectId, range]
  );

  const { data, loading, error, reload } = useAsyncData(
    () =>
      fetchTracesRequest(projectId, {
        range,
        search,
        service,
        failed,
        minDurationMs: minDurationMs !== "" ? Number(minDurationMs) : undefined,
        sortBy,
        order,
        page,
        limit: 20
      }),
    [projectId, range, search, service, failed, minDurationMs, sortBy, order, page]
  );

  const services = overviewData?.services || [];

  const columns = [
    {
      key: "traceId",
      label: "Trace ID",
      cellClassName: "font-mono text-xs text-slate-900 font-medium",
      render: (row) => `${row.traceId.slice(0, 14)}…`
    },
    {
      key: "rootOperation",
      label: "Root Operation",
      render: (row) => (
        <div className="flex items-center gap-2 min-w-0">
          {row.rootMethod && <MethodBadge method={row.rootMethod} />}
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 truncate">
              {row.rootService || "unknown"}
            </p>
            <p className="font-mono text-xs text-slate-500 truncate">{row.rootRoute || "—"}</p>
          </div>
        </div>
      )
    },
    {
      key: "totalDurationMs",
      label: "Duration",
      cellClassName: "tabular-nums text-xs font-semibold text-slate-900",
      render: (row) => formatDuration(row.totalDurationMs)
    },
    {
      key: "serviceCount",
      label: "Services",
      cellClassName: "tabular-nums text-xs"
    },
    {
      key: "spanCount",
      label: "Spans",
      cellClassName: "tabular-nums text-xs"
    },
    {
      key: "status",
      label: "Status",
      render: (row) =>
        row.hasError ? (
          <span className="inline-flex items-center px-2 py-0.5 rounded-md border text-xs font-semibold bg-rose-50 text-rose-700 border-rose-200">
            {row.failedSpanCount} failed
          </span>
        ) : row.rootStatusCode != null ? (
          <StatusBadge statusCode={row.rootStatusCode} />
        ) : (
          <span className="text-xs text-emerald-700 font-medium">OK</span>
        )
    },
    {
      key: "startedAt",
      label: "Timestamp",
      cellClassName: "text-xs text-slate-500",
      render: (row) => formatDateTime(row.startedAt)
    }
  ];

  return (
    <AppShell
      title="Trace Explorer"
      subtitle="Inspect end-to-end distributed traces across connected services"
      actions={
        <TimeRangeSelector
          value={range}
          onChange={(r) => {
            setRange(r);
            setPage(1);
          }}
        />
      }
    >
      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Search by trace ID"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search trace ID..."
            className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
          />
        </div>

        <select
          aria-label="Filter by service"
          value={service}
          onChange={(e) => {
            setService(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700"
        >
          <option value="">All services</option>
          {services.map((svc) => (
            <option key={svc} value={svc}>
              {svc}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by trace outcome"
          value={failed}
          onChange={(e) => {
            setFailed(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700"
        >
          <option value="">All traces</option>
          <option value="true">Failed traces only</option>
          <option value="false">Healthy traces only</option>
        </select>

        <input
          type="number"
          min="0"
          aria-label="Minimum duration (ms)"
          value={minDurationMs}
          onChange={(e) => {
            setMinDurationMs(e.target.value);
            setPage(1);
          }}
          placeholder="Min ms"
          className="w-28 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400"
        />

        <select
          aria-label="Sort traces"
          value={`${sortBy}:${order}`}
          onChange={(e) => {
            const [nextSort, nextOrder] = e.target.value.split(":");
            setSortBy(nextSort);
            setOrder(nextOrder);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700"
        >
          <option value="startedAt:desc">Newest first</option>
          <option value="startedAt:asc">Oldest first</option>
          <option value="totalDurationMs:desc">Slowest first</option>
          <option value="totalDurationMs:asc">Fastest first</option>
        </select>
      </div>

      {loading && <LoadingSpinner label="Loading traces..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}
      {!loading && !error && data && data.items.length === 0 && (
        <EmptyState
          icon={GitBranch}
          title="No traces match your filters"
          description="Send traffic through the multi-service demo or widen the time range and filters to inspect traces."
        />
      )}
      {!loading && !error && data && data.items.length > 0 && (
        <div className="space-y-4">
          <DataTable
            columns={columns}
            rows={data.items}
            getRowKey={(row) => row.traceId}
            onRowClick={(row) =>
              navigate(`/projects/${projectId}/traces/${encodeURIComponent(row.traceId)}`)
            }
          />
          <Pagination
            page={data.pagination.page}
            totalPages={data.pagination.totalPages}
            totalItems={data.pagination.totalItems}
            onPageChange={setPage}
          />
        </div>
      )}
    </AppShell>
  );
}
