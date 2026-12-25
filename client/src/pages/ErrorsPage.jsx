import { useState } from "react";
import { useParams, Link, useSearchParams } from "react-router-dom";
import { CheckCircle2 } from "lucide-react";
import { AppShell } from "../components/layout/AppShell.jsx";
import { fetchErrorsRequest } from "../api/analytics.api.js";
import { useAsyncData } from "../hooks/useAsyncData.js";
import { MethodBadge, StatusBadge } from "../components/common/StatusBadge.jsx";
import { TimeRangeSelector } from "../components/common/TimeRangeSelector.jsx";
import { LoadingSpinner } from "../components/common/LoadingSpinner.jsx";
import { ErrorState } from "../components/common/ErrorState.jsx";
import { EmptyState } from "../components/common/EmptyState.jsx";
import { formatDateTime, formatPercent, formatNumber } from "../utils/format.js";

export function ErrorsPage() {
  const { projectId } = useParams();
  const [searchParams] = useSearchParams();
  const service = searchParams.get("service") || "";
  const [range, setRange] = useState("24h");
  const [method, setMethod] = useState("");

  const { data, loading, error, reload } = useAsyncData(
    () => fetchErrorsRequest(projectId, { range, service, method, limit: 100 }),
    [projectId, range, service, method]
  );

  return (
    <AppShell
      title="Error Monitoring"
      subtitle="Grouped HTTP 5xx server failures (4xx client errors are excluded)"
      actions={<TimeRangeSelector value={range} onChange={setRange} />}
    >
      <div className="mb-4 flex items-center gap-2.5">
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
      </div>

      {loading && <LoadingSpinner label="Loading error groups..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}
      {!loading && !error && data && data.errors.length === 0 && (
        <EmptyState
          icon={CheckCircle2}
          title="No server errors recorded"
          description="No HTTP 5xx responses were captured in the selected time range."
        />
      )}
      {!loading && !error && data && data.errors.length > 0 && (
        <div className="space-y-3">
          {data.errors.map((group) => (
            <div
              key={`${group.serviceName}:${group.method}:${group.route}:${group.statusCode}`}
              className="rounded-xl bg-white border border-slate-200 p-4 flex flex-col gap-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <MethodBadge method={group.method} />
                  <span className="font-mono text-sm font-semibold text-slate-900 break-all">
                    {group.route}
                  </span>
                  <StatusBadge statusCode={group.statusCode} />
                  <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                    {group.serviceName}
                  </span>
                </div>

                <div className="flex items-center gap-4 text-xs">
                  <div>
                    <span className="text-slate-500">Frequency: </span>
                    <span className="font-semibold text-rose-600 tabular-nums">
                      {formatNumber(group.frequency)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Error rate: </span>
                    <span className="font-semibold text-rose-600 tabular-nums">
                      {formatPercent(group.errorRate)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap gap-4">
                  <span>First seen: {formatDateTime(group.firstSeenAt)}</span>
                  <span>Last seen: {formatDateTime(group.lastSeenAt)}</span>
                </div>

                {group.sampleRequestIds?.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span>Related requests:</span>
                    {group.sampleRequestIds.map((reqId) => (
                      <Link
                        key={reqId}
                        to={`/projects/${projectId}/requests/${encodeURIComponent(reqId)}`}
                        className="font-mono text-slate-800 bg-slate-100 hover:bg-slate-200 px-1.5 py-0.5 rounded"
                      >
                        {reqId.slice(0, 8)}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </AppShell>
  );
}
