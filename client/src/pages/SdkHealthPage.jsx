import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { RefreshCw, HeartPulse, AlertTriangle } from "lucide-react";
import { AppShell } from "../components/layout/AppShell.jsx";
import { fetchSdkHealthOverviewRequest, fetchSdkInstancesRequest } from "../api/sdkHealth.api.js";
import { useAsyncData } from "../hooks/useAsyncData.js";
import { MetricCard } from "../components/common/MetricCard.jsx";
import { LoadingSpinner } from "../components/common/LoadingSpinner.jsx";
import { ErrorState } from "../components/common/ErrorState.jsx";
import { EmptyState } from "../components/common/EmptyState.jsx";
import { Button } from "../components/common/Button.jsx";
import { Pagination } from "../components/common/Pagination.jsx";
import { formatNumber, formatDateTime } from "../utils/format.js";
import { getSdkStatusStyle, formatPercentOrDash } from "../utils/sdkHealth.js";

const POLL_INTERVAL_MS = 30000;

function SdkStatusBadge({ status }) {
  const style = getSdkStatusStyle(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium ${style.badgeClass}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${style.dotClass}`} aria-hidden="true" />
      {style.label}
    </span>
  );
}

export function SdkHealthPage() {
  const { projectId } = useParams();
  const [service, setService] = useState("");
  const [healthStatus, setHealthStatus] = useState("");
  const [sdkVersion, setSdkVersion] = useState("");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("lastSeenAt");
  const [order, setOrder] = useState("desc");
  const [page, setPage] = useState(1);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const { data, loading, error, reload } = useAsyncData(
    async () => {
      const [overview, list] = await Promise.all([
        fetchSdkHealthOverviewRequest(projectId),
        fetchSdkInstancesRequest(projectId, {
          service,
          healthStatus,
          sdkVersion,
          search,
          sortBy,
          order,
          page,
          limit: 20
        })
      ]);
      return { overview, list };
    },
    [projectId, service, healthStatus, sdkVersion, search, sortBy, order, page],
    { pollIntervalMs: autoRefresh ? POLL_INTERVAL_MS : 0 }
  );

  const overview = data?.overview;
  const items = data?.list?.items || [];
  const pagination = data?.list?.pagination;

  return (
    <AppShell
      title="SDK Health"
      subtitle="Cumulative lifetime telemetry delivery diagnostics per SDK instance"
      actions={
        <div className="flex items-center gap-2">
          <span className="hidden md:inline-flex rounded-md border border-slate-200 bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600">
            Lifetime cumulative counters
          </span>
          <Button
            variant={autoRefresh ? "secondary" : "ghost"}
            size="sm"
            onClick={() => setAutoRefresh((prev) => !prev)}
            title="Toggle 30s polling"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${autoRefresh ? "text-emerald-600" : ""}`} />
            <span className="hidden sm:inline">{autoRefresh ? "Live (30s)" : "Paused"}</span>
          </Button>
        </div>
      }
    >
      {loading && <LoadingSpinner label="Loading SDK health diagnostics..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}

      {!loading && !error && overview && overview.totalInstances === 0 && (
        <EmptyState
          icon={HeartPulse}
          title="No SDK health reports received yet"
          description="Updated @traceops/sdk instances automatically send periodic diagnostic snapshots to /api/v1/ingest/sdk-health."
          action={
            <Link to={`/projects/${projectId}/integration`}>
              <Button>View SDK Integration Guide</Button>
            </Link>
          }
        />
      )}

      {!loading && !error && overview && overview.totalInstances > 0 && (
        <div className="space-y-6">
          {overview.hasReliabilityRisk && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"
            >
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-600" />
              <div>
                <p className="font-semibold">Monitoring telemetry may be incomplete</p>
                <p className="text-xs text-amber-800 mt-0.5">
                  {overview.criticalInstances > 0 && `${overview.criticalInstances} critical · `}
                  {overview.degradedInstances > 0 && `${overview.degradedInstances} degraded · `}
                  {overview.staleInstances > 0 && `${overview.staleInstances} stale · `}
                  {overview.counters.eventsDropped > 0 &&
                    `${formatNumber(overview.counters.eventsDropped)} events dropped`}
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <MetricCard
              label="Total Instances"
              value={formatNumber(overview.totalInstances)}
              subtitle={`${overview.reportingInstances} actively reporting`}
            />
            <MetricCard
              label="Healthy / Issues"
              value={`${overview.healthyInstances} / ${overview.degradedInstances + overview.criticalInstances}`}
              subtitle={`${overview.staleInstances} stale · ${overview.stoppedInstances} stopped`}
              tone={
                overview.criticalInstances > 0
                  ? "danger"
                  : overview.degradedInstances > 0 || overview.staleInstances > 0
                    ? "warning"
                    : "success"
              }
            />
            <MetricCard
              label="Delivery Coverage"
              value={formatPercentOrDash(overview.metrics.deliveryCoveragePercent)}
              subtitle="Delivered / collected (lifetime)"
            />
            <MetricCard
              label="Batch Success Rate"
              value={formatPercentOrDash(overview.metrics.batchSuccessRatePercent)}
              subtitle={`${formatNumber(overview.counters.failedBatches)} failed batches`}
            />
            <MetricCard
              label="Events Collected"
              value={formatNumber(overview.counters.eventsCollected)}
              subtitle="Lifetime across active records"
            />
            <MetricCard
              label="Events Delivered"
              value={formatNumber(overview.counters.eventsDelivered)}
              tone="success"
            />
            <MetricCard
              label="Events Dropped"
              value={formatNumber(overview.counters.eventsDropped)}
              subtitle={`Drop rate: ${formatPercentOrDash(overview.metrics.eventDropRatePercent)}`}
              tone={overview.counters.eventsDropped > 0 ? "danger" : "default"}
            />
            <MetricCard
              label="Queued / In-Flight"
              value={`${formatNumber(overview.counters.queuedEvents)} / ${formatNumber(overview.counters.inFlightEvents)}`}
              subtitle={`Queue util: ${formatPercentOrDash(overview.metrics.queueUtilizationPercent)}`}
            />
          </div>

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="search"
              aria-label="Search SDK instances"
              placeholder="Search instance ID or service..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 w-60"
            />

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
              {overview.availableServices.map((svc) => (
                <option key={svc} value={svc}>
                  {svc}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by health status"
              value={healthStatus}
              onChange={(e) => {
                setHealthStatus(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700"
            >
              <option value="">All statuses</option>
              {["healthy", "degraded", "critical", "stale", "stopped", "unknown"].map((s) => (
                <option key={s} value={s}>
                  {getSdkStatusStyle(s).label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by SDK version"
              value={sdkVersion}
              onChange={(e) => {
                setSdkVersion(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700"
            >
              <option value="">All versions</option>
              {overview.availableSdkVersions.map((ver) => (
                <option key={ver} value={ver}>
                  v{ver}
                </option>
              ))}
            </select>

            <select
              aria-label="Sort instances"
              value={`${sortBy}:${order}`}
              onChange={(e) => {
                const [sb, ord] = e.target.value.split(":");
                setSortBy(sb);
                setOrder(ord);
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700"
            >
              <option value="lastSeenAt:desc">Last seen (newest)</option>
              <option value="lastSeenAt:asc">Last seen (oldest)</option>
              <option value="eventsDropped:desc">Dropped events (high–low)</option>
              <option value="consecutiveFailures:desc">Consecutive failures (high–low)</option>
              <option value="queuedEvents:desc">Queued events (high–low)</option>
              <option value="serviceName:asc">Service name (A–Z)</option>
            </select>
          </div>

          {/* Instances table */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Service / Instance</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Version</th>
                    <th className="px-4 py-3 text-right">Delivered / Collected</th>
                    <th className="px-4 py-3 text-right">Dropped</th>
                    <th className="px-4 py-3 text-right">Queue</th>
                    <th className="px-4 py-3 text-right">Fail Streak</th>
                    <th className="px-4 py-3">Last Seen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                        No SDK instances match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    items.map((inst) => (
                      <tr key={inst.instanceId} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <Link
                            to={`/projects/${projectId}/sdk-health/${encodeURIComponent(inst.instanceId)}`}
                            className="font-medium text-slate-900 hover:underline block"
                          >
                            {inst.serviceName}
                          </Link>
                          <span className="text-xs font-mono text-slate-500">
                            {inst.instanceId.slice(0, 12)}…
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <SdkStatusBadge status={inst.healthStatus} />
                        </td>
                        <td className="px-4 py-3 text-xs font-mono text-slate-600">
                          v{inst.sdkVersion}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                          {formatNumber(inst.counters.eventsDelivered)} /{" "}
                          {formatNumber(inst.counters.eventsCollected)}
                        </td>
                        <td
                          className={`px-4 py-3 text-right tabular-nums font-medium ${
                            inst.counters.eventsDropped > 0 ? "text-rose-600" : "text-slate-600"
                          }`}
                        >
                          {formatNumber(inst.counters.eventsDropped)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                          {formatPercentOrDash(inst.metrics.queueUtilizationPercent)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                          {inst.counters.consecutiveFailures}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                          {formatDateTime(inst.lastSeenAt)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {pagination && pagination.totalPages > 1 && (
            <Pagination
              page={pagination.page}
              totalPages={pagination.totalPages}
              onPageChange={setPage}
            />
          )}
        </div>
      )}
    </AppShell>
  );
}
