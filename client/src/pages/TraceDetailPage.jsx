import { useState, useMemo } from "react";
import { useParams, Link } from "react-router-dom";
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  Info,
  ExternalLink
} from "lucide-react";
import { AppShell } from "../components/layout/AppShell.jsx";
import { fetchTraceDetailRequest } from "../api/analytics.api.js";
import { useAsyncData } from "../hooks/useAsyncData.js";
import { MetricCard } from "../components/common/MetricCard.jsx";
import { MethodBadge, StatusBadge } from "../components/common/StatusBadge.jsx";
import { CopyButton } from "../components/common/CopyButton.jsx";
import { Button } from "../components/common/Button.jsx";
import { LoadingSpinner } from "../components/common/LoadingSpinner.jsx";
import { ErrorState } from "../components/common/ErrorState.jsx";
import { formatDuration, formatDateTime } from "../utils/format.js";
import { computeBarPosition, buildTimelineTicks, filterVisibleSpans } from "../utils/trace.js";

function SpanDetailRow({ label, value, mono = false, copyable = false }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 py-2 border-b border-slate-100 last:border-0">
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="flex items-center gap-2 text-xs text-slate-900">
        <span className={mono ? "font-mono break-all" : ""}>{value}</span>
        {copyable && value && <CopyButton text={value} label="Copy" size="sm" variant="ghost" />}
      </dd>
    </div>
  );
}

export function TraceDetailPage() {
  const { projectId, traceId } = useParams();
  const { data, loading, error, reload } = useAsyncData(
    () => fetchTraceDetailRequest(projectId, traceId),
    [projectId, traceId]
  );

  const [collapsedIds, setCollapsedIds] = useState(() => new Set());
  const [selectedSpanId, setSelectedSpanId] = useState(null);

  const visibleSpans = useMemo(
    () => filterVisibleSpans(data?.spans || [], collapsedIds),
    [data?.spans, collapsedIds]
  );

  const selectedSpan = useMemo(() => {
    if (!data?.spans?.length) return null;
    return data.spans.find((s) => s.spanId === selectedSpanId) || null;
  }, [data?.spans, selectedSpanId]);

  const toggleCollapse = (spanId) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(spanId)) next.delete(spanId);
      else next.add(spanId);
      return next;
    });
  };

  const totalMs = data?.totalDurationMs > 0 ? data.totalDurationMs : 1;
  const ticks = buildTimelineTicks(data?.totalDurationMs || 0);
  const serviceCount =
    data?.serviceCount ?? new Set((data?.spans || []).map((s) => s.serviceName)).size;
  const failedSpanCount =
    data?.failedSpanCount ?? (data?.spans || []).filter((s) => s.statusCode >= 500).length;

  return (
    <AppShell
      title="Trace Timeline"
      subtitle={`Trace ID: ${traceId}`}
      actions={
        <Link to={`/projects/${projectId}/traces`}>
          <Button variant="secondary" size="sm">
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Traces
          </Button>
        </Link>
      }
    >
      {loading && <LoadingSpinner label="Loading trace spans..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}
      {!loading && !error && data && (
        <div className="space-y-5">
          {/* Summary cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <MetricCard
              label="Total Observed Duration"
              value={formatDuration(data.totalDurationMs)}
              subtitle="Earliest start to latest end"
            />
            <MetricCard
              label="Services"
              value={String(serviceCount)}
              subtitle={(data.services || []).join(", ") || "Single service"}
            />
            <MetricCard
              label="Spans"
              value={String(data.spanCount)}
              subtitle={data.outcome || "ok"}
            />
            <MetricCard
              label="Failed Spans (5xx)"
              value={String(failedSpanCount)}
              tone={failedSpanCount > 0 ? "danger" : "success"}
            />
          </div>

          {/* Warnings for incomplete or cyclic traces */}
          {((data.missingParents && data.missingParents.length > 0) || data.hasCycles) && (
            <div
              className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 flex items-start gap-2.5 text-sm text-amber-800"
              role="status"
            >
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-600" />
              <div className="space-y-1">
                {data.missingParents?.length > 0 && (
                  <p>
                    <strong>Incomplete trace:</strong> {data.missingParents.length}{" "}
                    {data.missingParents.length === 1 ? "span references" : "spans reference"} a
                    parent span not yet ingested (independent SDK flush queues may still be
                    delivering events).
                  </p>
                )}
                {data.hasCycles && (
                  <p>
                    <strong>Cyclic relationship detected:</strong> TraceOps broke a malformed
                    parent-child cycle to keep rendering safe.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Waterfall timeline */}
          <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <div className="min-w-[760px]">
                {/* Header + ms ticks */}
                <div className="grid grid-cols-12 gap-3 px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500 items-center">
                  <div className="col-span-5">Service &amp; Operation</div>
                  <div className="col-span-2">Status / Duration</div>
                  <div className="col-span-5 relative h-5">
                    {ticks.map((tick) => (
                      <span
                        key={tick.pct}
                        className="absolute top-0 text-[10px] font-mono text-slate-500 -translate-x-1/2 first:translate-x-0 last:-translate-x-full whitespace-nowrap"
                        style={{ left: `${tick.pct}%` }}
                      >
                        {tick.label}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Span rows */}
                <div className="divide-y divide-slate-100">
                  {visibleSpans.map((span) => {
                    const depth = span.depth || 0;
                    const hasChildren = (span.childrenCount || 0) > 0;
                    const isCollapsed = collapsedIds.has(span.spanId);
                    const isSelected = selectedSpanId === span.spanId;
                    const { leftPct, widthPct } = computeBarPosition(
                      span.offsetMs,
                      span.durationMs,
                      totalMs
                    );

                    const barColor =
                      span.statusCode >= 500
                        ? "bg-rose-500"
                        : span.statusCode >= 400
                          ? "bg-amber-500"
                          : "bg-slate-800";

                    return (
                      <div
                        key={span.eventId || span.spanId}
                        role="button"
                        tabIndex={0}
                        aria-pressed={isSelected}
                        onClick={() => setSelectedSpanId(span.spanId)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedSpanId(span.spanId);
                          }
                        }}
                        className={`grid grid-cols-12 gap-3 items-center px-4 py-2.5 cursor-pointer transition-colors ${
                          isSelected
                            ? "bg-sky-50/70"
                            : span.statusCode >= 500
                              ? "bg-rose-50/30 hover:bg-rose-50/60"
                              : "hover:bg-slate-50"
                        }`}
                      >
                        <div
                          className="col-span-5 min-w-0 flex items-center gap-1.5"
                          style={{ paddingLeft: `${depth * 18}px` }}
                        >
                          {hasChildren ? (
                            <button
                              type="button"
                              aria-label={
                                isCollapsed
                                  ? `Expand ${span.serviceName}`
                                  : `Collapse ${span.serviceName}`
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleCollapse(span.spanId);
                              }}
                              className="p-0.5 rounded hover:bg-slate-200 text-slate-500 shrink-0"
                            >
                              {isCollapsed ? (
                                <ChevronRight className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          ) : (
                            <span className="w-4 shrink-0" />
                          )}
                          <MethodBadge method={span.method} />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 truncate flex items-center gap-1.5">
                              <span>{span.serviceName}</span>
                              {span.unresolvedParent && (
                                <span className="text-[10px] font-medium px-1.5 py-0.2 rounded bg-amber-100 text-amber-800">
                                  missing parent
                                </span>
                              )}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 truncate">
                              {span.route}
                            </p>
                          </div>
                        </div>

                        <div className="col-span-2 flex items-center gap-2">
                          <StatusBadge statusCode={span.statusCode} />
                          <span className="text-xs text-slate-700 tabular-nums">
                            {formatDuration(span.durationMs)}
                          </span>
                        </div>

                        <div className="col-span-5">
                          <div className="relative h-5 rounded bg-slate-100 overflow-hidden">
                            <div
                              data-testid={`span-bar-${span.spanId}`}
                              className={`absolute top-1 bottom-1 rounded ${barColor}`}
                              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                              title={`+${formatDuration(span.offsetMs)} | ${formatDuration(span.durationMs)}`}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Selected Span Inspector */}
          {selectedSpan && (
            <section
              aria-label="Selected span details"
              className="rounded-xl bg-white border border-slate-200 p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <div className="flex items-center gap-2">
                  <MethodBadge method={selectedSpan.method} />
                  <h2 className="text-sm font-semibold text-slate-900">
                    {selectedSpan.serviceName}{" "}
                    <span className="font-mono font-normal text-slate-500">
                      {selectedSpan.route}
                    </span>
                  </h2>
                  <StatusBadge statusCode={selectedSpan.statusCode} />
                </div>

                <Link
                  to={`/projects/${projectId}/requests/${encodeURIComponent(selectedSpan.requestId)}`}
                >
                  <Button variant="secondary" size="sm">
                    Open Request
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Button>
                </Link>
              </div>

              <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-8">
                <SpanDetailRow label="Service" value={selectedSpan.serviceName} />
                <SpanDetailRow
                  label="Duration (inclusive)"
                  value={formatDuration(selectedSpan.durationMs)}
                />
                <SpanDetailRow label="Outcome" value={selectedSpan.outcome} />
                <SpanDetailRow label="Status Code" value={String(selectedSpan.statusCode)} />
                <SpanDetailRow label="Started At" value={formatDateTime(selectedSpan.startedAt)} />
                <SpanDetailRow
                  label="Completed At"
                  value={formatDateTime(selectedSpan.completedAt)}
                />
                <SpanDetailRow label="Trace ID" value={selectedSpan.traceId} mono copyable />
                <SpanDetailRow label="Span ID" value={selectedSpan.spanId} mono copyable />
                <SpanDetailRow
                  label="Parent Span ID"
                  value={selectedSpan.parentSpanId || "None (root span)"}
                  mono
                />
                <SpanDetailRow label="Request ID" value={selectedSpan.requestId} mono copyable />
                <SpanDetailRow label="Trace Flags" value={selectedSpan.traceFlags || "01"} mono />
                <SpanDetailRow label="Offset" value={`+${formatDuration(selectedSpan.offsetMs)}`} />
              </dl>
            </section>
          )}

          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 flex items-start gap-2 text-xs text-slate-600">
            <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <p>
              Span durations are measured locally with a monotonic clock (inclusive of downstream
              calls). Cross-service timeline alignment uses wall-clock timestamps, so clock skew
              between hosts can slightly shift bar positions.
            </p>
          </div>
        </div>
      )}
    </AppShell>
  );
}
