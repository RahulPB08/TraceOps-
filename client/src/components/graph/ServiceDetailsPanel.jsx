import { Link } from "react-router-dom";
import { X, ArrowRight, ExternalLink } from "lucide-react";
import { fetchServiceDetailRequest } from "../../api/dependencies.api.js";
import { useAsyncData } from "../../hooks/useAsyncData.js";
import { getHealthStyle } from "../../utils/graphLayout.js";
import { formatDuration, formatDateTime, formatNumber, formatPercent } from "../../utils/format.js";
import { MethodBadge, StatusBadge } from "../common/StatusBadge.jsx";
import { LoadingSpinner } from "../common/LoadingSpinner.jsx";
import { ErrorState } from "../common/ErrorState.jsx";
import { Button } from "../common/Button.jsx";

export function ServiceDetailsPanel({ projectId, serviceName, range, onClose }) {
  const { data, loading, error, reload } = useAsyncData(
    () => fetchServiceDetailRequest(projectId, serviceName, { range }),
    [projectId, serviceName, range],
    { enabled: Boolean(serviceName) }
  );

  const svc = data?.service;
  const style = getHealthStyle(svc?.healthStatus);
  const encodedService = encodeURIComponent(serviceName);

  return (
    <aside
      aria-label="Service details"
      className="w-full xl:w-96 shrink-0 rounded-xl bg-white border border-slate-200 flex flex-col max-h-[700px] overflow-hidden"
    >
      <div className="flex items-start justify-between gap-2 px-4 py-3.5 border-b border-slate-200 bg-slate-50/70">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Service Details
          </p>
          <h2 className="text-base font-semibold text-slate-900 truncate">{serviceName}</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-md text-slate-400 hover:text-slate-700 cursor-pointer"
          aria-label="Close service details"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {loading && <LoadingSpinner label="Loading service details..." />}
        {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}
        {!loading && !error && svc && (
          <>
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-semibold ${style.badgeClass}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${style.dotClass}`} />
                {style.label}
              </span>
              <Link
                to={`/projects/${projectId}/incidents?service=${encodedService}`}
                className="text-xs font-medium text-slate-700 hover:underline"
              >
                View Incidents →
              </Link>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                <p className="text-slate-500">Requests</p>
                <p className="mt-0.5 text-base font-semibold text-slate-900 tabular-nums">
                  {formatNumber(svc.requestCount)}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                <p className="text-slate-500">Error Rate (5xx)</p>
                <p className="mt-0.5 text-base font-semibold text-slate-900 tabular-nums">
                  {formatPercent(svc.errorRate)}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                <p className="text-slate-500">Avg Latency</p>
                <p className="mt-0.5 text-base font-semibold text-slate-900 tabular-nums">
                  {formatDuration(svc.averageLatencyMs)}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                <p className="text-slate-500">P95 Latency</p>
                <p className="mt-0.5 text-base font-semibold text-slate-900 tabular-nums">
                  {formatDuration(svc.p95LatencyMs)}
                </p>
              </div>
            </div>

            <div className="text-xs text-slate-500 space-y-1">
              <p>First observed: {formatDateTime(svc.firstSeenAt)}</p>
              <p>Last observed: {formatDateTime(svc.lastSeenAt)}</p>
            </div>

            {/* Quick navigation actions */}
            <div className="grid grid-cols-2 gap-2">
              <Link to={`/projects/${projectId}/requests?service=${encodedService}`}>
                <Button variant="secondary" size="sm" className="w-full justify-between">
                  Requests
                  <ExternalLink className="w-3 h-3" />
                </Button>
              </Link>
              <Link to={`/projects/${projectId}/endpoints?service=${encodedService}`}>
                <Button variant="secondary" size="sm" className="w-full justify-between">
                  Endpoints
                  <ExternalLink className="w-3 h-3" />
                </Button>
              </Link>
              <Link to={`/projects/${projectId}/errors?service=${encodedService}`}>
                <Button variant="secondary" size="sm" className="w-full justify-between">
                  Errors
                  <ExternalLink className="w-3 h-3" />
                </Button>
              </Link>
              <Link to={`/projects/${projectId}/traces?service=${encodedService}`}>
                <Button variant="secondary" size="sm" className="w-full justify-between">
                  Traces
                  <ExternalLink className="w-3 h-3" />
                </Button>
              </Link>
            </div>

            {/* Incoming dependencies */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                Incoming Dependencies ({data.incomingDependencies.length})
              </h3>
              {data.incomingDependencies.length === 0 ? (
                <p className="text-xs text-slate-400">No observed callers (root or isolated).</p>
              ) : (
                <ul className="space-y-1.5">
                  {data.incomingDependencies.map((dep) => (
                    <li
                      key={dep.source}
                      className="flex items-center justify-between gap-2 text-xs rounded-lg border border-slate-200 px-2.5 py-1.5"
                    >
                      <span className="font-medium text-slate-800 truncate">{dep.source}</span>
                      <span className="text-slate-500 tabular-nums shrink-0">
                        {formatNumber(dep.requestCount)} req · {formatPercent(dep.errorRate)} err
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Outgoing dependencies */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                Outgoing Dependencies ({data.outgoingDependencies.length})
              </h3>
              {data.outgoingDependencies.length === 0 ? (
                <p className="text-xs text-slate-400">No observed downstream calls.</p>
              ) : (
                <ul className="space-y-1.5">
                  {data.outgoingDependencies.map((dep) => (
                    <li
                      key={dep.target}
                      className="flex items-center justify-between gap-2 text-xs rounded-lg border border-slate-200 px-2.5 py-1.5"
                    >
                      <span className="font-medium text-slate-800 truncate flex items-center gap-1">
                        <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                        {dep.target}
                      </span>
                      <span className="text-slate-500 tabular-nums shrink-0">
                        {formatNumber(dep.requestCount)} req ·{" "}
                        {formatDuration(dep.averageLatencyMs)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Top endpoints */}
            {data.topEndpoints.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                  Top Endpoints
                </h3>
                <ul className="space-y-1.5">
                  {data.topEndpoints.slice(0, 5).map((ep) => (
                    <li
                      key={`${ep.method}:${ep.route}`}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <MethodBadge method={ep.method} />
                        <span className="font-mono text-slate-700 truncate">{ep.route}</span>
                      </div>
                      <span className="text-slate-500 tabular-nums shrink-0">
                        {formatDuration(ep.avgLatencyMs)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Recent failed requests */}
            {data.recentFailedRequests.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                  Recent Failed Requests (5xx)
                </h3>
                <ul className="space-y-1.5">
                  {data.recentFailedRequests.slice(0, 5).map((req) => (
                    <li key={req.eventId}>
                      <Link
                        to={`/projects/${projectId}/requests/${encodeURIComponent(req.requestId)}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-rose-100 bg-rose-50/40 hover:bg-rose-50 px-2.5 py-1.5 text-xs"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <StatusBadge statusCode={req.statusCode} />
                          <span className="font-mono text-slate-800 truncate">{req.route}</span>
                        </div>
                        <span className="text-slate-500 tabular-nums shrink-0">
                          {formatDuration(req.durationMs)}
                        </span>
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
