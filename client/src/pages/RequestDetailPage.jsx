import { useParams, Link } from "react-router-dom";
import { ArrowLeft, GitBranch, ShieldCheck } from "lucide-react";
import { AppShell } from "../components/layout/AppShell.jsx";
import { fetchRequestDetailRequest } from "../api/analytics.api.js";
import { useAsyncData } from "../hooks/useAsyncData.js";
import { StatusBadge, MethodBadge } from "../components/common/StatusBadge.jsx";
import { Button } from "../components/common/Button.jsx";
import { LoadingSpinner } from "../components/common/LoadingSpinner.jsx";
import { ErrorState } from "../components/common/ErrorState.jsx";
import { CopyButton } from "../components/common/CopyButton.jsx";
import { formatDuration, formatDateTime } from "../utils/format.js";

function DetailRow({ label, value, mono = false, copyable = false }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 py-3 border-b border-slate-100 last:border-0">
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="flex items-center gap-2 text-sm text-slate-900">
        <span className={`${mono ? "font-mono text-xs break-all" : ""}`}>{value}</span>
        {copyable && value && <CopyButton text={value} label="Copy" size="sm" variant="ghost" />}
      </dd>
    </div>
  );
}

export function RequestDetailPage() {
  const { projectId, requestId } = useParams();
  const { data, loading, error, reload } = useAsyncData(
    () => fetchRequestDetailRequest(projectId, requestId),
    [projectId, requestId]
  );

  const req = data?.request;

  return (
    <AppShell
      title="Request Details"
      subtitle={req ? `${req.method} ${req.route}` : "Inspect request metadata and trace context"}
      actions={
        <Link to={`/projects/${projectId}/requests`}>
          <Button variant="secondary" size="sm">
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Requests
          </Button>
        </Link>
      }
    >
      {loading && <LoadingSpinner label="Loading request details..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}
      {!loading && !error && req && (
        <div className="space-y-5 max-w-4xl">
          <div className="rounded-xl bg-white border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <MethodBadge method={req.method} />
              <span className="font-mono text-sm font-semibold text-slate-900 break-all">
                {req.route}
              </span>
              <StatusBadge statusCode={req.statusCode} />
            </div>
            <Link to={`/projects/${projectId}/traces/${encodeURIComponent(req.traceId)}`}>
              <Button size="sm">
                <GitBranch className="w-3.5 h-3.5" />
                Inspect Trace ({data.spanCount} {data.spanCount === 1 ? "span" : "spans"})
              </Button>
            </Link>
          </div>

          <div className="rounded-xl bg-white border border-slate-200 px-5 py-2">
            <dl>
              <DetailRow label="Service" value={req.serviceName} />
              <DetailRow label="Duration" value={formatDuration(req.durationMs)} />
              <DetailRow label="Outcome" value={req.outcome} />
              <DetailRow label="Server Error (5xx)" value={req.isError ? "Yes" : "No"} />
              <DetailRow label="Started At" value={formatDateTime(req.startedAt)} />
              <DetailRow label="Completed At" value={formatDateTime(req.completedAt)} />
              <DetailRow label="Ingested At" value={formatDateTime(req.receivedAt)} />
              <DetailRow label="Request ID" value={req.requestId} mono copyable />
              <DetailRow label="Event ID" value={req.eventId} mono copyable />
              <DetailRow label="Trace ID" value={req.traceId} mono copyable />
              <DetailRow label="Span ID" value={req.spanId} mono copyable />
              <DetailRow
                label="Parent Span ID"
                value={req.parentSpanId || "None (root span)"}
                mono
              />
            </dl>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex items-start gap-2.5 text-sm text-slate-600">
            <ShieldCheck className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
            <p>
              By design, TraceOps does not store request bodies, response bodies, cookies,
              authorization headers, query parameters, or raw error stack traces.
            </p>
          </div>
        </div>
      )}
    </AppShell>
  );
}
