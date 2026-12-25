import { useParams, Link } from "react-router-dom";
import { ArrowLeft, AlertTriangle } from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Cell
} from "recharts";
import { AppShell } from "../components/layout/AppShell.jsx";
import { fetchSdkInstanceDetailRequest } from "../api/sdkHealth.api.js";
import { useAsyncData } from "../hooks/useAsyncData.js";
import { MetricCard } from "../components/common/MetricCard.jsx";
import { LoadingSpinner } from "../components/common/LoadingSpinner.jsx";
import { ErrorState } from "../components/common/ErrorState.jsx";
import { formatNumber, formatDateTime } from "../utils/format.js";
import { getSdkStatusStyle, formatPercentOrDash, DROP_REASON_LABELS } from "../utils/sdkHealth.js";

export function SdkInstanceDetailPage() {
  const { projectId, instanceId } = useParams();

  const {
    data: instance,
    loading,
    error,
    reload
  } = useAsyncData(
    () => fetchSdkInstanceDetailRequest(projectId, instanceId),
    [projectId, instanceId]
  );

  const statusStyle = instance ? getSdkStatusStyle(instance.healthStatus) : null;
  const chartData = instance
    ? [
        { name: "Delivered", count: instance.counters.eventsDelivered || 0, color: "#10b981" },
        { name: "Dropped", count: instance.counters.eventsDropped || 0, color: "#f43f5e" },
        { name: "Queued", count: instance.counters.queuedEvents || 0, color: "#f59e0b" },
        { name: "In-Flight", count: instance.counters.inFlightEvents || 0, color: "#6366f1" }
      ]
    : [];

  return (
    <AppShell
      title={instance ? `${instance.serviceName} — SDK Instance` : "SDK Instance Details"}
      subtitle={instanceId}
      actions={
        <Link
          to={`/projects/${projectId}/sdk-health`}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to SDK Health
        </Link>
      }
    >
      {loading && <LoadingSpinner label="Loading SDK instance diagnostics..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}

      {!loading && !error && instance && (
        <div className="space-y-6">
          {/* Identity & Status Banner */}
          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2.5">
                  <h2 className="text-lg font-semibold text-slate-900">{instance.serviceName}</h2>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium ${statusStyle.badgeClass}`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${statusStyle.dotClass}`}
                      aria-hidden="true"
                    />
                    {statusStyle.label}
                  </span>
                </div>
                <p className="text-xs font-mono text-slate-500 break-all">{instance.instanceId}</p>
              </div>
              <span className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600">
                SDK v{instance.sdkVersion} · Sequence #{instance.lastSequence}
              </span>
            </div>

            {instance.healthReasons?.length > 0 && (
              <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                <ul className="list-disc list-inside space-y-0.5">
                  {instance.healthReasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </div>
            )}

            <dl className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs border-t border-slate-100 pt-4">
              <div>
                <dt className="text-slate-400">Started At</dt>
                <dd className="text-slate-800 font-medium mt-0.5">
                  {formatDateTime(instance.startedAt)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-400">Last Seen (Server Clock)</dt>
                <dd className="text-slate-800 font-medium mt-0.5">
                  {formatDateTime(instance.lastSeenAt)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-400">Report Interval</dt>
                <dd className="text-slate-800 font-medium mt-0.5">
                  {Math.round(instance.reportIntervalMs / 1000)}s
                </dd>
              </div>
              <div>
                <dt className="text-slate-400">Shutdown Reported</dt>
                <dd className="text-slate-800 font-medium mt-0.5">
                  {instance.shutdownReportedAt ? formatDateTime(instance.shutdownReportedAt) : "—"}
                </dd>
              </div>
            </dl>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <MetricCard
              label="Events Collected"
              value={formatNumber(instance.counters.eventsCollected)}
              subtitle="Lifetime cumulative"
            />
            <MetricCard
              label="Delivery Coverage"
              value={formatPercentOrDash(instance.metrics.deliveryCoveragePercent)}
              subtitle={`Finalized ok: ${formatPercentOrDash(instance.metrics.finalizedSuccessRatePercent)}`}
            />
            <MetricCard
              label="Queue Utilization"
              value={formatPercentOrDash(instance.metrics.queueUtilizationPercent)}
              subtitle={`${formatNumber(instance.queue.maxObservedSize)} peak / ${formatNumber(instance.queue.capacity)} cap`}
            />
            <MetricCard
              label="Accounting Gap"
              value={formatNumber(instance.metrics.accountingGap)}
              subtitle="Collected − (del + drop + q + fly)"
              tone={instance.metrics.accountingGap === 0 ? "success" : "warning"}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Event Accounting Chart */}
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">
                Lifetime Event Accounting
              </h3>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                      {chartData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Drop Reasons */}
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">
                Dropped Events by Reason
              </h3>
              <dl className="space-y-3 text-sm">
                {Object.entries(DROP_REASON_LABELS).map(([key, label]) => {
                  const val = instance.droppedByReason?.[key] || 0;
                  return (
                    <div key={key} className="flex items-center justify-between">
                      <dt className="text-slate-600">{label}</dt>
                      <dd
                        className={`font-semibold tabular-nums ${
                          val > 0 ? "text-rose-600" : "text-slate-700"
                        }`}
                      >
                        {formatNumber(val)}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Transport Diagnostics */}
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">Transport Diagnostics</h3>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-slate-500 text-xs">Batch Attempts</dt>
                  <dd className="font-semibold tabular-nums">
                    {formatNumber(instance.counters.batchAttempts)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 text-xs">Batch Success Rate</dt>
                  <dd className="font-semibold tabular-nums">
                    {formatPercentOrDash(instance.metrics.batchSuccessRatePercent)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 text-xs">Successful / Failed</dt>
                  <dd className="font-semibold tabular-nums">
                    {formatNumber(instance.counters.successfulBatches)} /{" "}
                    {formatNumber(instance.counters.failedBatches)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 text-xs">Retry Attempts</dt>
                  <dd className="font-semibold tabular-nums">
                    {formatNumber(instance.counters.retryAttempts)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 text-xs">Timeouts</dt>
                  <dd className="font-semibold tabular-nums">
                    {formatNumber(instance.counters.timeouts || 0)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 text-xs">Network Failures</dt>
                  <dd className="font-semibold tabular-nums">
                    {formatNumber(instance.counters.networkFailures || 0)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 text-xs">HTTP 4xx Rejections</dt>
                  <dd className="font-semibold tabular-nums">
                    {formatNumber(instance.counters.httpRejections || 0)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 text-xs">Consecutive Failures</dt>
                  <dd className="font-semibold tabular-nums">
                    {formatNumber(instance.counters.consecutiveFailures)}
                  </dd>
                </div>
              </dl>
            </div>

            {/* Lifecycle Timestamps */}
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">Lifecycle Timestamps</h3>
              <dl className="space-y-2.5 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Last Event Collected</dt>
                  <dd className="text-slate-800 text-xs font-mono">
                    {instance.timestamps?.lastCollectedAt
                      ? formatDateTime(instance.timestamps.lastCollectedAt)
                      : "—"}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Last Successful Delivery</dt>
                  <dd className="text-slate-800 text-xs font-mono">
                    {instance.timestamps?.lastSuccessfulDeliveryAt
                      ? formatDateTime(instance.timestamps.lastSuccessfulDeliveryAt)
                      : "—"}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Last Failed Delivery</dt>
                  <dd className="text-slate-800 text-xs font-mono">
                    {instance.timestamps?.lastFailedDeliveryAt
                      ? formatDateTime(instance.timestamps.lastFailedDeliveryAt)
                      : "—"}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Last Flush Completed</dt>
                  <dd className="text-slate-800 text-xs font-mono">
                    {instance.timestamps?.lastFlushAt
                      ? formatDateTime(instance.timestamps.lastFlushAt)
                      : "—"}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
