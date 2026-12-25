import { Link } from "react-router-dom";
import { X, ArrowRight, GitBranch } from "lucide-react";
import { fetchDependencyDetailRequest } from "../../api/dependencies.api.js";
import { useAsyncData } from "../../hooks/useAsyncData.js";
import { getHealthStyle } from "../../utils/graphLayout.js";
import { formatDuration, formatDateTime, formatNumber, formatPercent } from "../../utils/format.js";
import { MethodBadge, StatusBadge } from "../common/StatusBadge.jsx";
import { LoadingSpinner } from "../common/LoadingSpinner.jsx";
import { ErrorState } from "../common/ErrorState.jsx";

export function DependencyDetailsPanel({ projectId, source, target, range, onClose }) {
  const { data, loading, error, reload } = useAsyncData(
    () => fetchDependencyDetailRequest(projectId, { source, target, range, limit: 10 }),
    [projectId, source, target, range],
    { enabled: Boolean(source && target) }
  );

  const style = getHealthStyle(data?.healthStatus);

  return (
    <aside
      aria-label="Dependency details"
      className="w-full xl:w-96 shrink-0 rounded-xl bg-white border border-slate-200 flex flex-col max-h-[700px] overflow-hidden"
    >
      <div className="flex items-start justify-between gap-2 px-4 py-3.5 border-b border-slate-200 bg-slate-50/70">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Dependency Details
          </p>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5 flex-wrap">
            <span>{source}</span>
            <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span>{target}</span>
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-md text-slate-400 hover:text-slate-700 cursor-pointer"
          aria-label="Close dependency details"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {loading && <LoadingSpinner label="Loading dependency details..." />}
        {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}
        {!loading && !error && data && (
          <>
            <div className="flex items-center justify-between gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-semibold ${style.badgeClass}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${style.dotClass}`} />
                {style.label}
              </span>
              <span className="text-[11px] text-slate-500">{data.latencyLabel}</span>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                <p className="text-slate-500">Observed Calls</p>
                <p className="mt-0.5 text-base font-semibold text-slate-900 tabular-nums">
                  {formatNumber(data.requestCount)}
                </p>
                <p className="text-[10px] text-slate-500">
                  {data.successfulRequests} ok · {data.failedRequests} failed
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                <p className="text-slate-500">Error Rate (5xx)</p>
                <p className="mt-0.5 text-base font-semibold text-slate-900 tabular-nums">
                  {formatPercent(data.errorRate)}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                <p className="text-slate-500">Avg Downstream</p>
                <p className="mt-0.5 text-base font-semibold text-slate-900 tabular-nums">
                  {formatDuration(data.averageLatencyMs)}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                <p className="text-slate-500">P95 Downstream</p>
                <p className="mt-0.5 text-base font-semibold text-slate-900 tabular-nums">
                  {formatDuration(data.p95LatencyMs)}
                </p>
              </div>
            </div>

            {/* Status distribution */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                HTTP Status Breakdown
              </h3>
              <div className="grid grid-cols-4 gap-2 text-center text-xs">
                {data.statusDistribution.map((item) => (
                  <div
                    key={item.bucket}
                    className="rounded-lg border border-slate-200 bg-slate-50 py-1.5"
                  >
                    <p className="text-[10px] text-slate-500">{item.bucket}</p>
                    <p className="font-semibold text-slate-900 tabular-nums">{item.count}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Related traces */}
            {data.relatedTraceIds?.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                  Related Distributed Traces
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {data.relatedTraceIds.slice(0, 8).map((traceId) => (
                    <Link
                      key={traceId}
                      to={`/projects/${projectId}/traces/${encodeURIComponent(traceId)}`}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 px-2 py-1 font-mono text-[11px] text-slate-800"
                    >
                      <GitBranch className="w-3 h-3 text-slate-400" />
                      {traceId.slice(0, 10)}…
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {/* Recent interactions */}
            {data.recentInteractions?.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                  Recent Interactions
                </h3>
                <ul className="space-y-1.5">
                  {data.recentInteractions.map((item) => (
                    <li key={item.eventId}>
                      <Link
                        to={`/projects/${projectId}/traces/${encodeURIComponent(item.traceId)}`}
                        className="flex flex-col gap-1 rounded-lg border border-slate-200 hover:bg-slate-50 px-2.5 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <MethodBadge method={item.method} />
                            <StatusBadge statusCode={item.statusCode} />
                          </div>
                          <span className="tabular-nums text-slate-700 font-medium">
                            {formatDuration(item.durationMs)}
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-slate-600 truncate">
                          {item.route}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {formatDateTime(item.startedAt)}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
