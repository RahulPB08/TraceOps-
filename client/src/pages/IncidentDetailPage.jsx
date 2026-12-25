import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { ArrowLeft, CheckCircle2, GitBranch, ExternalLink } from "lucide-react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine
} from "recharts";
import { AppShell } from "../components/layout/AppShell.jsx";
import {
  fetchIncidentDetailRequest,
  acknowledgeIncidentRequest,
  resolveIncidentRequest
} from "../api/alerts.api.js";
import { fetchIncidentNotificationsRequest } from "../api/notifications.api.js";
import {
  getDeliveryStatusStyle,
  EVENT_TYPE_LABELS,
  PROVIDER_LABELS
} from "../utils/notifications.js";
import { extractErrorMessage } from "../api/http.js";
import { useAsyncData } from "../hooks/useAsyncData.js";
import { useToast } from "../context/ToastContext.jsx";
import { MetricCard } from "../components/common/MetricCard.jsx";
import { Button } from "../components/common/Button.jsx";
import { Modal } from "../components/common/Modal.jsx";
import { LoadingSpinner } from "../components/common/LoadingSpinner.jsx";
import { ErrorState } from "../components/common/ErrorState.jsx";
import { formatDuration, formatDateTime, formatShortTime } from "../utils/format.js";
import { formatMetricValue, getIncidentStatusTone, getSeverityTone } from "../utils/alerts.js";

export function IncidentDetailPage() {
  const { projectId, incidentId } = useParams();
  const { notify } = useToast();
  const { data, loading, error, reload } = useAsyncData(async () => {
    const [detail, notifications] = await Promise.all([
      fetchIncidentDetailRequest(projectId, incidentId),
      fetchIncidentNotificationsRequest(projectId, incidentId).catch(() => [])
    ]);
    return { ...detail, notifications };
  }, [projectId, incidentId]);

  const [acking, setAcking] = useState(false);
  const [resolveOpen, setResolveOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [resolving, setResolving] = useState(false);

  const incident = data?.incident;

  const handleAck = async () => {
    setAcking(true);
    try {
      await acknowledgeIncidentRequest(projectId, incidentId);
      notify("Incident acknowledged");
      void reload();
    } catch (err) {
      notify(extractErrorMessage(err, "Unable to acknowledge incident."), "error");
    } finally {
      setAcking(false);
    }
  };

  const handleResolve = async () => {
    setResolving(true);
    try {
      await resolveIncidentRequest(projectId, incidentId, reason.trim() || undefined);
      setResolveOpen(false);
      setReason("");
      notify("Incident resolved manually");
      void reload();
    } catch (err) {
      notify(extractErrorMessage(err, "Unable to resolve incident."), "error");
    } finally {
      setResolving(false);
    }
  };

  const chartPoints = (data?.metricHistory || []).map((pt) => ({
    ...pt,
    label: formatShortTime(pt.timestamp, "1h")
  }));

  const serviceQuery = incident?.serviceName
    ? `?service=${encodeURIComponent(incident.serviceName)}`
    : "";

  return (
    <AppShell
      title={incident ? incident.title : "Incident Details"}
      subtitle={incident ? `Detected ${formatDateTime(incident.detectedAt)}` : "Incident lifecycle"}
      actions={
        <div className="flex items-center gap-2">
          <Link to={`/projects/${projectId}/incidents`}>
            <Button variant="secondary" size="sm">
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </Button>
          </Link>
          {incident?.status === "open" && (
            <Button variant="secondary" size="sm" onClick={handleAck} disabled={acking}>
              {acking ? "Acknowledging..." : "Acknowledge"}
            </Button>
          )}
          {incident?.status !== "resolved" && incident && (
            <Button variant="primary" size="sm" onClick={() => setResolveOpen(true)}>
              <CheckCircle2 className="w-3.5 h-3.5" />
              Resolve
            </Button>
          )}
        </div>
      }
    >
      {loading && <LoadingSpinner label="Loading incident details..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}

      {!loading && !error && incident && (
        <div className="space-y-5">
          {/* Status header */}
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex rounded-md border px-2.5 py-0.5 text-xs font-semibold capitalize ${getSeverityTone(incident.severity)}`}
            >
              {incident.severity}
            </span>
            <span
              className={`inline-flex rounded-md border px-2.5 py-0.5 text-xs font-semibold capitalize ${getIncidentStatusTone(incident.status)}`}
            >
              {incident.status}
            </span>
            {incident.resolutionType && (
              <span className="text-xs text-slate-500">
                Resolution: <strong>{incident.resolutionType}</strong>
              </span>
            )}
            <span className="text-xs text-slate-500">
              {incident.sourceType === "uptime_monitor" ? "Monitor" : "Rule"}:{" "}
              <strong>{incident.ruleConfigurationSnapshot?.name || "Alert Rule"}</strong>
              {incident.sourceType === "uptime_monitor" && incident.monitorId && (
                <>
                  {" "}
                  (
                  <Link
                    to={`/projects/${projectId}/uptime/${incident.monitorId}`}
                    className="underline hover:text-slate-900"
                  >
                    View monitor
                  </Link>
                  )
                </>
              )}
            </span>
          </div>

          {/* Metric summary cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <MetricCard
              label="Trigger Value"
              value={formatMetricValue(incident.triggerValue, incident.metric)}
              subtitle={`Threshold: ${formatMetricValue(incident.threshold, incident.metric)}`}
            />
            <MetricCard
              label="Latest Value"
              value={formatMetricValue(incident.currentValue, incident.metric)}
              subtitle={`Recovery: ${formatMetricValue(incident.recoveryThreshold, incident.metric)}`}
            />
            <MetricCard
              label="Worst Observed"
              value={formatMetricValue(incident.peakValue, incident.metric)}
              tone="danger"
            />
            <MetricCard
              label="Duration"
              value={formatDuration(incident.durationMs)}
              subtitle={`${incident.sampleCount} samples`}
            />
          </div>

          {/* Reconstructed Metric History */}
          <div className="rounded-xl bg-white border border-slate-200 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Metric History</h2>
                <p className="text-xs text-slate-500">{data.metricHistorySource}</p>
              </div>
            </div>
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartPoints} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#64748b" }} />
                  <YAxis tick={{ fontSize: 11, fill: "#64748b" }} />
                  <Tooltip
                    formatter={(val) => [formatMetricValue(val, incident.metric), incident.metric]}
                  />
                  <ReferenceLine
                    y={incident.threshold}
                    stroke="#e11d48"
                    strokeDasharray="4 4"
                    label={{ value: "Trigger", position: "insideTopRight", fontSize: 10 }}
                  />
                  <ReferenceLine
                    y={incident.recoveryThreshold}
                    stroke="#10b981"
                    strokeDasharray="4 4"
                    label={{ value: "Recovery", position: "insideBottomRight", fontSize: 10 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="value"
                    stroke="#0f172a"
                    strokeWidth={2}
                    connectNulls
                    dot={{ r: 2 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Timeline */}
            <div className="rounded-xl bg-white border border-slate-200 p-5">
              <h2 className="text-sm font-semibold text-slate-900 mb-3">Lifecycle Timeline</h2>
              <ol className="space-y-3 border-l-2 border-slate-200 pl-4">
                {(incident.timeline || []).map((entry, idx) => (
                  <li key={`${entry.type}-${idx}`} className="relative">
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-800 absolute -left-[21px] top-1.5" />
                    <p className="text-xs text-slate-400">{formatDateTime(entry.timestamp)}</p>
                    <p className="text-sm text-slate-800">{entry.message}</p>
                  </li>
                ))}
              </ol>
            </div>

            {/* Investigation actions & related traces */}
            <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 mb-2">Investigate</h2>
                <div className="grid grid-cols-2 gap-2">
                  <Link to={`/projects/${projectId}/requests${serviceQuery}`}>
                    <Button variant="secondary" size="sm" className="w-full justify-between">
                      Requests
                      <ExternalLink className="w-3 h-3" />
                    </Button>
                  </Link>
                  <Link to={`/projects/${projectId}/errors${serviceQuery}`}>
                    <Button variant="secondary" size="sm" className="w-full justify-between">
                      Errors
                      <ExternalLink className="w-3 h-3" />
                    </Button>
                  </Link>
                  <Link to={`/projects/${projectId}/traces${serviceQuery}`}>
                    <Button variant="secondary" size="sm" className="w-full justify-between">
                      Traces
                      <ExternalLink className="w-3 h-3" />
                    </Button>
                  </Link>
                  <Link to={`/projects/${projectId}/dependencies`}>
                    <Button variant="secondary" size="sm" className="w-full justify-between">
                      Service Map
                      <ExternalLink className="w-3 h-3" />
                    </Button>
                  </Link>
                </div>
              </div>

              {data.notifications?.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                    Notification History
                  </h3>
                  <ul className="space-y-1.5 text-xs">
                    {data.notifications.map((d) => {
                      const st = getDeliveryStatusStyle(d.status);
                      return (
                        <li
                          key={d.id}
                          className="flex items-center justify-between gap-2 rounded-md border border-slate-200 px-2.5 py-1.5"
                        >
                          <Link
                            to={`/projects/${projectId}/notifications/deliveries/${d.id}`}
                            className="font-medium text-slate-800 hover:underline truncate"
                          >
                            {PROVIDER_LABELS[d.provider] || d.provider}:{" "}
                            {EVENT_TYPE_LABELS[d.eventType] || d.eventType}
                          </Link>
                          <span
                            className={`inline-flex shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium ${st.badgeClass}`}
                          >
                            {st.label}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {incident.relatedTraceIds?.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                    Related Traces
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {incident.relatedTraceIds.slice(0, 10).map((traceId) => (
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
            </div>
          </div>
        </div>
      )}

      <Modal
        open={resolveOpen}
        title="Resolve Incident Manually"
        onClose={() => setResolveOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setResolveOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleResolve} disabled={resolving}>
              {resolving ? "Resolving..." : "Confirm Resolution"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            Optionally record why this incident is being resolved manually. If the metric remains
            breached, a new incident may open after consecutive evaluations.
          </p>
          <textarea
            rows={3}
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Optional resolution note..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
      </Modal>
    </AppShell>
  );
}
