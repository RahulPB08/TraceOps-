import { useState, useEffect, useRef } from "react";
import { useParams, Link } from "react-router-dom";
import { RefreshCw, Code2, AlertTriangle } from "lucide-react";
import { AppShell } from "../components/layout/AppShell.jsx";
import {
  fetchOverviewRequest,
  fetchTimeseriesRequest,
  fetchEndpointsRequest
} from "../api/analytics.api.js";
import { fetchSdkHealthOverviewRequest } from "../api/sdkHealth.api.js";
import { useAsyncData } from "../hooks/useAsyncData.js";
import { useRealtimeMonitoring } from "../context/RealtimeMonitoringContext.jsx";
import { MetricCard } from "../components/common/MetricCard.jsx";
import { TimeRangeSelector } from "../components/common/TimeRangeSelector.jsx";
import { LoadingSpinner } from "../components/common/LoadingSpinner.jsx";
import { ErrorState } from "../components/common/ErrorState.jsx";
import { EmptyState } from "../components/common/EmptyState.jsx";
import { Button } from "../components/common/Button.jsx";
import { RequestsChart } from "../components/charts/RequestsChart.jsx";
import { LatencyChart } from "../components/charts/LatencyChart.jsx";
import { ErrorChart } from "../components/charts/ErrorChart.jsx";
import { StatusDistributionChart } from "../components/charts/StatusDistributionChart.jsx";
import { SlowestEndpointsChart } from "../components/charts/SlowestEndpointsChart.jsx";
import { formatNumber, formatDuration, formatPercent } from "../utils/format.js";

const POLL_INTERVAL_MS = 15000;

export function DashboardPage() {
  const { projectId } = useParams();
  const [range, setRange] = useState("24h");
  const [service, setService] = useState("");
  const [method, setMethod] = useState("");
  const [status, setStatus] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(true);

  const filters = { range, service, method, status };
  const realtime = useRealtimeMonitoring();
  const sseConnected = Boolean(realtime?.isLive);

  // Use 15s polling only as fallback when SSE is not connected.
  const pollIntervalMs = autoRefresh && !sseConnected ? POLL_INTERVAL_MS : 0;

  const { data, loading, error, reload } = useAsyncData(
    async () => {
      const [overview, timeseries, slowest, sdkHealthResult] = await Promise.all([
        fetchOverviewRequest(projectId, filters),
        fetchTimeseriesRequest(projectId, filters),
        fetchEndpointsRequest(projectId, {
          ...filters,
          sortBy: "avgLatencyMs",
          order: "desc",
          limit: 6
        }),
        fetchSdkHealthOverviewRequest(projectId)
          .then((value) => ({ data: value, error: null }))
          .catch((err) => ({ data: null, error: err?.message || "SDK health unavailable" }))
      ]);
      return {
        overview,
        timeseries,
        slowest,
        sdkHealth: sdkHealthResult.data,
        sdkHealthError: sdkHealthResult.error
      };
    },
    [projectId, range, service, method, status],
    { pollIntervalMs }
  );

  // Debounce SSE refreshes so bursts don't flood MongoDB aggregations or rate limits.
  const debounceTimerRef = useRef(null);
  useEffect(() => {
    if (!realtime?.subscribe || !autoRefresh) return undefined;
    const unsubscribe = realtime.subscribe(({ type }) => {
      if (type !== "metrics.invalidated" && type !== "sdk.health_updated") return;
      if (debounceTimerRef.current) return;
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void reload({ silent: true });
      }, 10000);
    });
    return () => {
      unsubscribe();
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [realtime, autoRefresh, reload]);

  const metrics = data?.overview?.metrics;
  const services = data?.overview?.services || [];
  const hasEvents = metrics && metrics.totalRequests > 0;

  return (
    <AppShell
      title="Monitoring Dashboard"
      subtitle="Live performance metrics, traffic trends, and error breakdown"
      actions={
        <div className="flex items-center gap-2">
          <TimeRangeSelector value={range} onChange={setRange} />
          <Button
            variant={autoRefresh ? "secondary" : "ghost"}
            size="sm"
            onClick={() => setAutoRefresh((prev) => !prev)}
            title="Toggle 15s polling"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${autoRefresh ? "text-emerald-600" : ""}`} />
            <span className="hidden sm:inline">{autoRefresh ? "Live (15s)" : "Paused"}</span>
          </Button>
        </div>
      }
    >
      {/* Filters */}
      <div className="mb-5 flex flex-wrap items-center gap-2.5">
        <select
          aria-label="Filter by service"
          value={service}
          onChange={(e) => setService(e.target.value)}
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
          aria-label="Filter by status code"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700"
        >
          <option value="">All statuses</option>
          <option value="2xx">2xx Success</option>
          <option value="3xx">3xx Redirect</option>
          <option value="4xx">4xx Client error</option>
          <option value="5xx">5xx Server error</option>
        </select>

        {(service || method || status) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setService("");
              setMethod("");
              setStatus("");
            }}
          >
            Clear filters
          </Button>
        )}
      </div>

      {loading && <LoadingSpinner label="Loading metrics..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}

      {!loading && !error && metrics && !hasEvents && (
        <EmptyState
          icon={Code2}
          title="No request telemetry in this time range"
          description="Integrate @traceops/sdk into your Express app or run the demo traffic generator to see live metrics and charts."
          action={
            <Link to={`/projects/${projectId}/integration`}>
              <Button>View SDK Integration Guide</Button>
            </Link>
          }
        />
      )}

      {!loading && !error && hasEvents && (
        <div className="space-y-6">
          {data?.sdkHealthError && !data?.sdkHealth && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-600"
            >
              <span>SDK health status is temporarily unavailable ({data.sdkHealthError}).</span>
              <Link
                to={`/projects/${projectId}/sdk-health`}
                className="font-medium underline whitespace-nowrap"
              >
                Open SDK Health
              </Link>
            </div>
          )}

          {data?.sdkHealth?.hasReliabilityRisk && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                <span>
                  SDK diagnostics report degraded, stale, or dropped telemetry. Request metrics
                  above may be incomplete.
                </span>
              </div>
              <Link
                to={`/projects/${projectId}/sdk-health`}
                className="font-semibold underline whitespace-nowrap"
              >
                Inspect SDK Health
              </Link>
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <MetricCard
              label="Total Requests"
              value={formatNumber(metrics.totalRequests)}
              subtitle={`${metrics.abortedRequests} aborted`}
            />
            <MetricCard
              label="Avg Response Time"
              value={formatDuration(metrics.avgLatencyMs)}
              subtitle="Mean latency across window"
            />
            <MetricCard
              label="P95 Response Time"
              value={formatDuration(metrics.p95LatencyMs)}
              subtitle="95% of requests faster than this"
            />
            <MetricCard
              label="Server Error Rate"
              value={formatPercent(metrics.serverErrorRate)}
              subtitle="5xx responses / total requests"
              tone={
                metrics.serverErrorRate >= 5
                  ? "danger"
                  : metrics.serverErrorRate > 0
                    ? "warning"
                    : "success"
              }
            />
            <MetricCard
              label="Successful (2xx–3xx)"
              value={formatNumber(metrics.successfulRequests)}
              tone="success"
            />
            <MetricCard
              label="Client Errors (4xx)"
              value={formatNumber(metrics.clientErrors)}
              tone={metrics.clientErrors > 0 ? "warning" : "default"}
            />
            <MetricCard
              label="Server Errors (5xx)"
              value={formatNumber(metrics.serverErrors)}
              tone={metrics.serverErrors > 0 ? "danger" : "default"}
            />
            <MetricCard
              label="Active Endpoints"
              value={formatNumber(metrics.activeEndpoints)}
              subtitle="Unique method + route templates"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <RequestsChart points={data.timeseries.points} range={range} />
            <LatencyChart points={data.timeseries.points} range={range} />
            <ErrorChart points={data.timeseries.points} range={range} />
            <StatusDistributionChart distribution={data.overview.statusDistribution} />
          </div>

          <SlowestEndpointsChart endpoints={data.slowest.endpoints} />
        </div>
      )}
    </AppShell>
  );
}
