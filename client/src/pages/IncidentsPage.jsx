import { useState, useEffect } from "react";
import { useParams, useNavigate, useSearchParams, Link } from "react-router-dom";
import { Search, ShieldAlert, RefreshCw } from "lucide-react";
import { AppShell } from "../components/layout/AppShell.jsx";
import { fetchIncidentOverviewRequest, listIncidentsRequest } from "../api/alerts.api.js";
import { useAsyncData } from "../hooks/useAsyncData.js";
import { MetricCard } from "../components/common/MetricCard.jsx";
import { DataTable } from "../components/common/DataTable.jsx";
import { TimeRangeSelector } from "../components/common/TimeRangeSelector.jsx";
import { Pagination } from "../components/common/Pagination.jsx";
import { LoadingSpinner } from "../components/common/LoadingSpinner.jsx";
import { ErrorState } from "../components/common/ErrorState.jsx";
import { EmptyState } from "../components/common/EmptyState.jsx";
import { Button } from "../components/common/Button.jsx";
import { formatDuration, formatDateTime } from "../utils/format.js";
import { formatMetricValue, getIncidentStatusTone, getSeverityTone } from "../utils/alerts.js";

const POLL_INTERVAL_MS = 20000;

export function IncidentsPage() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [range, setRange] = useState("7d");
  const [status, setStatus] = useState("");
  const [severity, setSeverity] = useState("");
  const [service, setService] = useState(() => searchParams.get("service") || "");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const { data, loading, error, reload } = useAsyncData(
    async () => {
      const [overview, list] = await Promise.all([
        fetchIncidentOverviewRequest(projectId, { range }),
        listIncidentsRequest(projectId, {
          range,
          status,
          severity,
          service,
          search,
          page,
          limit: 20
        })
      ]);
      return { overview, list };
    },
    [projectId, range, status, severity, service, search, page],
    { pollIntervalMs: POLL_INTERVAL_MS }
  );

  const ov = data?.overview;
  const list = data?.list;
  const services = ov?.services || [];

  const columns = [
    {
      key: "title",
      label: "Incident",
      render: (row) => (
        <div className="min-w-0">
          <p className="font-semibold text-slate-900 truncate">{row.title}</p>
          <p className="text-xs text-slate-500 font-mono truncate">
            {row.serviceName || "Entire project"}
            {row.route ? ` · ${row.method} ${row.route}` : ""}
          </p>
        </div>
      )
    },
    {
      key: "severity",
      label: "Severity",
      render: (row) => (
        <span
          className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-semibold capitalize ${getSeverityTone(row.severity)}`}
        >
          {row.severity}
        </span>
      )
    },
    {
      key: "status",
      label: "Status",
      render: (row) => (
        <span
          className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-semibold capitalize ${getIncidentStatusTone(row.status)}`}
        >
          {row.status}
        </span>
      )
    },
    {
      key: "currentValue",
      label: "Current / Threshold",
      cellClassName: "tabular-nums text-xs",
      render: (row) => (
        <span>
          <strong>{formatMetricValue(row.currentValue, row.metric)}</strong>{" "}
          <span className="text-slate-400">/ {formatMetricValue(row.threshold, row.metric)}</span>
        </span>
      )
    },
    {
      key: "detectedAt",
      label: "Detected",
      cellClassName: "text-xs text-slate-500",
      render: (row) => formatDateTime(row.detectedAt)
    },
    {
      key: "durationMs",
      label: "Duration",
      cellClassName: "tabular-nums text-xs text-slate-700",
      render: (row) => formatDuration(row.durationMs)
    }
  ];

  return (
    <AppShell
      title="Incidents"
      subtitle="Track active and historical incidents detected by configured alert rules"
      actions={
        <div className="flex items-center gap-2">
          <TimeRangeSelector
            value={range}
            onChange={(r) => {
              setRange(r);
              setPage(1);
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => reload()}
            aria-label="Refresh incidents"
            title="Refresh incidents"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
          <Link to={`/projects/${projectId}/alert-rules`}>
            <Button variant="secondary" size="sm">
              Manage Rules
            </Button>
          </Link>
        </div>
      }
    >
      {loading && <LoadingSpinner label="Loading incidents..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}

      {!loading && !error && ov && list && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <MetricCard
              label="Open Incidents"
              value={String(ov.openIncidents)}
              tone={ov.openIncidents > 0 ? "danger" : "default"}
            />
            <MetricCard
              label="Acknowledged"
              value={String(ov.acknowledgedIncidents)}
              tone={ov.acknowledgedIncidents > 0 ? "warning" : "default"}
            />
            <MetricCard label="Resolved" value={String(ov.resolvedIncidents)} tone="success" />
            <MetricCard
              label="Active Critical"
              value={String(ov.activeCriticalIncidents)}
              tone={ov.activeCriticalIncidents > 0 ? "danger" : "default"}
              subtitle={`Avg resolve: ${formatDuration(ov.avgResolutionMs)}`}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                aria-label="Search incidents"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search incidents..."
                className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-1.5 text-sm"
              />
            </div>

            <select
              aria-label="Filter by incident status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            >
              <option value="">All statuses</option>
              <option value="open">Open</option>
              <option value="acknowledged">Acknowledged</option>
              <option value="resolved">Resolved</option>
            </select>

            <select
              aria-label="Filter by severity"
              value={severity}
              onChange={(e) => {
                setSeverity(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            >
              <option value="">All severities</option>
              <option value="critical">Critical</option>
              <option value="warning">Warning</option>
            </select>

            <select
              aria-label="Filter by service"
              value={service}
              onChange={(e) => {
                setService(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            >
              <option value="">All services</option>
              {services.map((svc) => (
                <option key={svc} value={svc}>
                  {svc}
                </option>
              ))}
            </select>
          </div>

          {list.items.length === 0 ? (
            <EmptyState
              icon={ShieldAlert}
              title="No incidents recorded"
              description="No incidents matched your filters in this time range. Configure alert rules to monitor services automatically."
              action={
                <Link to={`/projects/${projectId}/alert-rules`}>
                  <Button variant="secondary">Configure Alert Rules</Button>
                </Link>
              }
            />
          ) : (
            <div className="space-y-4">
              <DataTable
                columns={columns}
                rows={list.items}
                getRowKey={(row) => row.id}
                onRowClick={(row) => navigate(`/projects/${projectId}/incidents/${row.id}`)}
              />
              <Pagination
                page={list.pagination.page}
                totalPages={list.pagination.totalPages}
                totalItems={list.pagination.totalItems}
                onPageChange={setPage}
              />
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}
