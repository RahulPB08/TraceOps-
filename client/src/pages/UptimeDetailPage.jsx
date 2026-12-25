import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { ArrowLeft, Zap, Pause, Play, AlertTriangle } from "lucide-react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine
} from "recharts";
import { AppShell } from "../components/layout/AppShell.jsx";
import {
  fetchUptimeMonitorDetailRequest,
  fetchUptimeTimeseriesRequest,
  fetchUptimeChecksRequest,
  fetchUptimeOutagesRequest,
  runManualUptimeCheckRequest,
  setUptimeMonitorStatusRequest
} from "../api/uptime.api.js";
import { extractErrorMessage } from "../api/http.js";
import { useAsyncData } from "../hooks/useAsyncData.js";
import { useToast } from "../context/ToastContext.jsx";
import { MetricCard } from "../components/common/MetricCard.jsx";
import { Button } from "../components/common/Button.jsx";
import { Pagination } from "../components/common/Pagination.jsx";
import { LoadingSpinner } from "../components/common/LoadingSpinner.jsx";
import { ErrorState } from "../components/common/ErrorState.jsx";
import { formatDuration, formatDateTime, formatShortTime } from "../utils/format.js";
import { getUptimeStatusStyle, formatAvailabilityPercent } from "../utils/uptime.js";

export function UptimeDetailPage() {
  const { projectId, monitorId } = useParams();
  const { notify } = useToast();
  const [range, setRange] = useState("24h");
  const [page, setPage] = useState(1);
  const [probing, setProbing] = useState(false);

  const { data, loading, error, reload } = useAsyncData(async () => {
    const [detail, timeseries, checks, outages] = await Promise.all([
      fetchUptimeMonitorDetailRequest(projectId, monitorId, { range }),
      fetchUptimeTimeseriesRequest(projectId, monitorId, { range }),
      fetchUptimeChecksRequest(projectId, monitorId, { range, page, limit: 15 }),
      fetchUptimeOutagesRequest(projectId, monitorId, { range })
    ]);
    return { detail, timeseries, checks, outages };
  }, [projectId, monitorId, range, page]);

  const monitor = data?.detail?.monitor;
  const summary = data?.detail?.summary;
  const style = monitor ? getUptimeStatusStyle(monitor.effectiveStatus) : null;

  const chartPoints = (data?.timeseries?.points || []).map((pt) => ({
    ...pt,
    label: formatShortTime(pt.timestamp, range)
  }));

  const handleProbe = async () => {
    setProbing(true);
    try {
      const res = await runManualUptimeCheckRequest(projectId, monitorId);
      notify(
        res.check.success
          ? `Diagnostic probe OK (HTTP ${res.check.statusCode}, ${res.check.responseTimeMs}ms)`
          : `Diagnostic probe failed: ${res.check.outcome}`
      );
      void reload();
    } catch (err) {
      notify(extractErrorMessage(err, "Manual probe failed."), "error");
    } finally {
      setProbing(false);
    }
  };

  const handleToggle = async () => {
    if (!monitor) return;
    try {
      await setUptimeMonitorStatusRequest(projectId, monitorId, !monitor.enabled);
      notify(monitor.enabled ? "Monitor paused" : "Monitor resumed");
      void reload();
    } catch (err) {
      notify(extractErrorMessage(err, "Unable to update monitor status."), "error");
    }
  };

  return (
    <AppShell
      title={monitor ? monitor.name : "Monitor Details"}
      subtitle={monitor ? `${monitor.method} ${monitor.url}` : "Uptime monitor details"}
      actions={
        <div className="flex items-center gap-2">
          <select
            aria-label="Select time range"
            value={range}
            onChange={(e) => {
              setRange(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="1h">Last hour</option>
            <option value="24h">Last 24h</option>
            <option value="7d">Last 7 days</option>
          </select>
          <Button variant="secondary" size="sm" onClick={handleProbe} disabled={probing}>
            <Zap className="w-3.5 h-3.5" />
            {probing ? "Probing..." : "Run Check"}
          </Button>
          {monitor && (
            <Button variant="secondary" size="sm" onClick={handleToggle}>
              {monitor.enabled ? (
                <Pause className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              {monitor.enabled ? "Pause" : "Resume"}
            </Button>
          )}
          <Link to={`/projects/${projectId}/uptime`}>
            <Button variant="ghost" size="sm">
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </Button>
          </Link>
        </div>
      }
    >
      {loading && <LoadingSpinner label="Loading monitor analytics..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}

      {!loading && !error && monitor && summary && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-xs font-medium ${style.badgeClass}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${style.dotClass}`} aria-hidden="true" />
              {style.label}
            </span>
            <span className="text-xs text-slate-500">
              Every {monitor.intervalSeconds}s · Timeout {monitor.timeoutMs}ms · Expects{" "}
              {monitor.expectedStatusCodes.join(", ")}
            </span>
            {monitor.serviceName && (
              <span className="rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-xs text-slate-700">
                Service: {monitor.serviceName}
              </span>
            )}
          </div>

          {summary.monitoringCoveragePercent !== null && summary.monitoringCoveragePercent < 70 && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
              <span>
                Monitoring coverage is{" "}
                {formatAvailabilityPercent(summary.monitoringCoveragePercent)} (
                {summary.eligibleChecks} of ~{summary.expectedChecks} expected checks).
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <MetricCard
              label="Observed Availability"
              value={formatAvailabilityPercent(summary.observedAvailabilityPercent)}
              subtitle={`${summary.successfulChecks}/${summary.eligibleChecks} eligible checks`}
            />
            <MetricCard
              label="Monitoring Coverage"
              value={formatAvailabilityPercent(summary.monitoringCoveragePercent)}
              subtitle={`${summary.monitoringErrors} non-eligible errors`}
            />
            <MetricCard
              label="Avg / P95 Latency"
              value={`${summary.avgResponseTimeMs !== null ? formatDuration(summary.avgResponseTimeMs) : "—"} / ${summary.p95ResponseTimeMs !== null ? formatDuration(summary.p95ResponseTimeMs) : "—"}`}
              subtitle="Successful checks only"
            />
            <MetricCard
              label="Confirmed Outages"
              value={String(summary.confirmedOutageCount)}
              subtitle={formatDuration(summary.confirmedOutageDurationMs)}
              tone={summary.confirmedOutageCount > 0 ? "danger" : "default"}
            />
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <h2 className="text-sm font-semibold text-slate-900 mb-3">
              Response Time (Successful Checks)
            </h2>
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartPoints}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} unit="ms" />
                  <Tooltip />
                  <ReferenceLine
                    y={monitor.responseTimeThresholdMs}
                    stroke="#f59e0b"
                    strokeDasharray="4 4"
                    label={{ value: "Slow threshold", position: "insideTopRight", fontSize: 10 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="avgResponseTimeMs"
                    stroke="#0f172a"
                    strokeWidth={2}
                    connectNulls={false}
                    dot={{ r: 2 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Recent checks */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200">
                <h2 className="text-sm font-semibold text-slate-900">Recent Checks</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase tracking-wide">
                    <tr>
                      <th className="px-3 py-2 text-left">Time</th>
                      <th className="px-3 py-2 text-left">Outcome</th>
                      <th className="px-3 py-2 text-right">Status</th>
                      <th className="px-3 py-2 text-right">Latency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.checks.items.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-6 text-center text-slate-500">
                          No checks recorded in this window.
                        </td>
                      </tr>
                    ) : (
                      data.checks.items.map((chk) => (
                        <tr key={chk.id}>
                          <td className="px-3 py-2 whitespace-nowrap text-slate-600">
                            {formatDateTime(chk.startedAt)}
                            {chk.isManual && (
                              <span className="ml-1.5 rounded bg-slate-100 px-1 py-0.5 text-[10px] text-slate-500">
                                manual
                              </span>
                            )}
                          </td>
                          <td
                            className={`px-3 py-2 font-medium ${
                              chk.success
                                ? "text-emerald-700"
                                : chk.eligibleForAvailability
                                  ? "text-rose-600"
                                  : "text-amber-700"
                            }`}
                            title={chk.errorMessage || ""}
                          >
                            {chk.outcome}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {chk.statusCode ?? "—"}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatDuration(chk.responseTimeMs)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              {data.checks.pagination.totalPages > 1 && (
                <div className="p-3 border-t border-slate-100">
                  <Pagination
                    page={data.checks.pagination.page}
                    totalPages={data.checks.pagination.totalPages}
                    onPageChange={setPage}
                  />
                </div>
              )}
            </div>

            {/* Outage history */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200">
                <h2 className="text-sm font-semibold text-slate-900">Outage History</h2>
              </div>
              {data.outages.outages.length === 0 ? (
                <p className="px-4 py-6 text-xs text-slate-500 text-center">
                  No confirmed outages in this window.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {data.outages.outages.map((o) => (
                    <li key={o.incidentId} className="px-4 py-3 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <Link
                          to={`/projects/${projectId}/incidents/${o.incidentId}`}
                          className="font-semibold text-slate-900 hover:underline"
                        >
                          {o.title}
                        </Link>
                        <span className="capitalize text-slate-500">{o.status}</span>
                      </div>
                      <p className="text-slate-600">{o.reason}</p>
                      <p className="text-slate-400">
                        Detected {formatDateTime(o.detectedAt)} · Duration{" "}
                        {formatDuration(o.durationMs)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
