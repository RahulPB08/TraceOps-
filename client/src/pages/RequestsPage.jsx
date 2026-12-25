import { useState, useEffect } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { Search } from "lucide-react";
import { AppShell } from "../components/layout/AppShell.jsx";
import { fetchRequestsRequest, fetchOverviewRequest } from "../api/analytics.api.js";
import { useAsyncData } from "../hooks/useAsyncData.js";
import { DataTable } from "../components/common/DataTable.jsx";
import { StatusBadge, MethodBadge } from "../components/common/StatusBadge.jsx";
import { TimeRangeSelector } from "../components/common/TimeRangeSelector.jsx";
import { Pagination } from "../components/common/Pagination.jsx";
import { LoadingSpinner } from "../components/common/LoadingSpinner.jsx";
import { ErrorState } from "../components/common/ErrorState.jsx";
import { formatDuration, formatDateTime } from "../utils/format.js";

export function RequestsPage() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [range, setRange] = useState("24h");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [method, setMethod] = useState("");
  const [status, setStatus] = useState("");
  const [service, setService] = useState(() => searchParams.get("service") || "");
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
      fetchRequestsRequest(projectId, {
        range,
        search,
        method,
        status,
        service,
        sortBy,
        order,
        page,
        limit: 20
      }),
    [projectId, range, search, method, status, service, sortBy, order, page]
  );

  const services = overviewData?.services || [];

  const columns = [
    {
      key: "method",
      label: "Method",
      render: (row) => <MethodBadge method={row.method} />
    },
    {
      key: "route",
      label: "Endpoint",
      cellClassName: "font-mono text-xs text-slate-900 max-w-xs truncate",
      render: (row) => row.route
    },
    {
      key: "serviceName",
      label: "Service",
      cellClassName: "text-xs"
    },
    {
      key: "statusCode",
      label: "Status",
      render: (row) => <StatusBadge statusCode={row.statusCode} />
    },
    {
      key: "durationMs",
      label: "Duration",
      cellClassName: "tabular-nums text-xs font-medium",
      render: (row) => formatDuration(row.durationMs)
    },
    {
      key: "startedAt",
      label: "Timestamp",
      cellClassName: "text-xs text-slate-500",
      render: (row) => formatDateTime(row.startedAt)
    },
    {
      key: "traceId",
      label: "Trace ID",
      cellClassName: "font-mono text-xs text-slate-500",
      render: (row) => `${row.traceId.slice(0, 12)}…`
    }
  ];

  return (
    <AppShell
      title="Request Explorer"
      subtitle="Search, filter, and inspect individual API request events"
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
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Search endpoint"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search endpoint (e.g. /api/orders)"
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
          aria-label="Filter by HTTP method"
          value={method}
          onChange={(e) => {
            setMethod(e.target.value);
            setPage(1);
          }}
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
          aria-label="Filter by status code"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700"
        >
          <option value="">All statuses</option>
          <option value="2xx">2xx Success</option>
          <option value="3xx">3xx Redirect</option>
          <option value="4xx">4xx Client error</option>
          <option value="5xx">5xx Server error</option>
        </select>

        <select
          aria-label="Sort requests"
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
          <option value="durationMs:desc">Slowest first</option>
          <option value="durationMs:asc">Fastest first</option>
        </select>
      </div>

      {loading && <LoadingSpinner label="Loading requests..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}
      {!loading && !error && data && (
        <div className="space-y-4">
          <DataTable
            columns={columns}
            rows={data.items}
            getRowKey={(row) => row.eventId}
            onRowClick={(row) =>
              navigate(`/projects/${projectId}/requests/${encodeURIComponent(row.requestId)}`)
            }
            emptyText="No matching requests found for the selected filters."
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
