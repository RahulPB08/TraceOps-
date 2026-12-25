import { useParams, Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "../components/layout/AppShell.jsx";
import { fetchTraceDetailRequest } from "../api/analytics.api.js";
import { useAsyncData } from "../hooks/useAsyncData.js";
import { MethodBadge, StatusBadge } from "../components/common/StatusBadge.jsx";
import { Button } from "../components/common/Button.jsx";
import { LoadingSpinner } from "../components/common/LoadingSpinner.jsx";
import { ErrorState } from "../components/common/ErrorState.jsx";
import { formatDuration, formatDateTime } from "../utils/format.js";

function computeDepths(spans) {
  const bySpanId = new Map(spans.map((s) => [s.spanId, s]));
  const cache = new Map();

  function getDepth(span) {
    if (cache.has(span.spanId)) return cache.get(span.spanId);
    if (!span.parentSpanId || !bySpanId.has(span.parentSpanId)) {
      cache.set(span.spanId, 0);
      return 0;
    }
    const parentDepth = getDepth(bySpanId.get(span.parentSpanId));
    const depth = Math.min(parentDepth + 1, 6);
    cache.set(span.spanId, depth);
    return depth;
  }

  return new Map(spans.map((s) => [s.spanId, getDepth(s)]));
}

export function TraceDetailPage() {
  const { projectId, traceId } = useParams();
  const { data, loading, error, reload } = useAsyncData(
    () => fetchTraceDetailRequest(projectId, traceId),
    [projectId, traceId]
  );

  const totalMs = data?.totalDurationMs > 0 ? data.totalDurationMs : 1;
  const depths = data?.spans ? computeDepths(data.spans) : new Map();

  return (
    <AppShell
      title="Trace Timeline"
      subtitle={`Trace ID: ${traceId}`}
      actions={
        <Link to={`/projects/${projectId}/requests`}>
          <Button variant="secondary" size="sm">
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Requests
          </Button>
        </Link>
      }
    >
      {loading && <LoadingSpinner label="Loading trace spans..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}
      {!loading && !error && data && (
        <div className="space-y-5">
          <div className="rounded-xl bg-white border border-slate-200 p-4 flex flex-wrap gap-6 text-sm">
            <div>
              <p className="text-xs text-slate-500 uppercase tracking-wide">Spans</p>
              <p className="font-semibold text-slate-900 tabular-nums">{data.spanCount}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500 uppercase tracking-wide">Total Duration</p>
              <p className="font-semibold text-slate-900 tabular-nums">
                {formatDuration(data.totalDurationMs)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 uppercase tracking-wide">Started</p>
              <p className="text-slate-800">{formatDateTime(data.startedAt)}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500 uppercase tracking-wide">Completed</p>
              <p className="text-slate-800">{formatDateTime(data.completedAt)}</p>
            </div>
          </div>

          <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
            <div className="grid grid-cols-12 gap-3 px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <div className="col-span-5">Service &amp; Endpoint</div>
              <div className="col-span-2">Status</div>
              <div className="col-span-5">Timeline (relative to trace start)</div>
            </div>

            <div className="divide-y divide-slate-100">
              {data.spans.map((span) => {
                const depth = depths.get(span.spanId) || 0;
                const leftPct = Math.min(98, (span.offsetMs / totalMs) * 100);
                const widthPct = Math.max(
                  2,
                  Math.min(100 - leftPct, (span.durationMs / totalMs) * 100)
                );
                const barColor =
                  span.statusCode >= 500
                    ? "bg-rose-500"
                    : span.statusCode >= 400
                      ? "bg-amber-500"
                      : "bg-slate-800";

                return (
                  <Link
                    key={span.eventId}
                    to={`/projects/${projectId}/requests/${encodeURIComponent(span.requestId)}`}
                    className="grid grid-cols-12 gap-3 items-center px-4 py-3 hover:bg-slate-50 transition-colors"
                  >
                    <div
                      className="col-span-5 min-w-0 flex items-center gap-2"
                      style={{ paddingLeft: `${depth * 18}px` }}
                    >
                      <MethodBadge method={span.method} />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 truncate">
                          {span.serviceName}
                        </p>
                        <p className="font-mono text-xs text-slate-500 truncate">{span.route}</p>
                      </div>
                    </div>

                    <div className="col-span-2 flex items-center gap-2">
                      <StatusBadge statusCode={span.statusCode} />
                      <span className="text-xs text-slate-600 tabular-nums">
                        {formatDuration(span.durationMs)}
                      </span>
                    </div>

                    <div className="col-span-5">
                      <div className="relative h-5 rounded bg-slate-100 overflow-hidden">
                        <div
                          className={`absolute top-1 bottom-1 rounded ${barColor}`}
                          style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                          title={`+${formatDuration(span.offsetMs)} | ${formatDuration(span.durationMs)}`}
                        />
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
