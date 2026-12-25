import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { ArrowLeft, RotateCw } from "lucide-react";
import { AppShell } from "../components/layout/AppShell.jsx";
import {
  fetchNotificationDeliveryDetailRequest,
  retryNotificationDeliveryRequest
} from "../api/notifications.api.js";
import { extractErrorMessage } from "../api/http.js";
import { useAsyncData } from "../hooks/useAsyncData.js";
import { useToast } from "../context/ToastContext.jsx";
import { Button } from "../components/common/Button.jsx";
import { LoadingSpinner } from "../components/common/LoadingSpinner.jsx";
import { ErrorState } from "../components/common/ErrorState.jsx";
import { formatDateTime, formatDuration } from "../utils/format.js";
import {
  PROVIDER_LABELS,
  EVENT_TYPE_LABELS,
  getDeliveryStatusStyle
} from "../utils/notifications.js";

export function NotificationDeliveryDetailPage() {
  const { projectId, deliveryId } = useParams();
  const { notify } = useToast();
  const [retrying, setRetrying] = useState(false);

  const {
    data: delivery,
    loading,
    error,
    reload
  } = useAsyncData(
    () => fetchNotificationDeliveryDetailRequest(projectId, deliveryId),
    [projectId, deliveryId]
  );

  const handleRetry = async () => {
    setRetrying(true);
    try {
      await retryNotificationDeliveryRequest(projectId, deliveryId);
      notify("Retry queued (may deliver a duplicate if previously accepted)");
      void reload();
    } catch (err) {
      notify(extractErrorMessage(err, "Unable to retry delivery."), "error");
    } finally {
      setRetrying(false);
    }
  };

  const st = delivery ? getDeliveryStatusStyle(delivery.status) : null;

  return (
    <AppShell
      title="Notification Delivery Details"
      subtitle={deliveryId}
      actions={
        <div className="flex items-center gap-2">
          {delivery?.status === "failed" && (
            <Button size="sm" onClick={handleRetry} disabled={retrying}>
              <RotateCw className="w-3.5 h-3.5" />
              {retrying ? "Queuing..." : "Retry Delivery"}
            </Button>
          )}
          <Link to={`/projects/${projectId}/notifications`}>
            <Button variant="ghost" size="sm">
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </Button>
          </Link>
        </div>
      }
    >
      {loading && <LoadingSpinner label="Loading delivery details..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}

      {!loading && !error && delivery && (
        <div className="space-y-5">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <h2 className="text-base font-semibold text-slate-900">
                  {EVENT_TYPE_LABELS[delivery.eventType] || delivery.eventType}
                </h2>
                <span
                  className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-medium ${st.badgeClass}`}
                >
                  {st.label}
                </span>
              </div>
              <Link
                to={`/projects/${projectId}/incidents/${delivery.incidentId}`}
                className="text-xs font-medium underline text-slate-700 hover:text-slate-900"
              >
                View incident: {delivery.incidentTitle}
              </Link>
            </div>

            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs border-t border-slate-100 pt-3">
              <div>
                <dt className="text-slate-400">Integration</dt>
                <dd className="text-slate-800 font-medium mt-0.5">
                  {delivery.integrationName} ({PROVIDER_LABELS[delivery.provider]})
                </dd>
              </div>
              <div>
                <dt className="text-slate-400">Attempts</dt>
                <dd className="text-slate-800 font-medium mt-0.5">
                  {delivery.attemptCount}/{delivery.maxAttempts}
                </dd>
              </div>
              <div>
                <dt className="text-slate-400">Event ID</dt>
                <dd className="text-slate-800 font-mono mt-0.5 break-all">{delivery.eventId}</dd>
              </div>
              <div>
                <dt className="text-slate-400">Delivered At</dt>
                <dd className="text-slate-800 font-medium mt-0.5">
                  {delivery.deliveredAt ? formatDateTime(delivery.deliveredAt) : "—"}
                </dd>
              </div>
            </dl>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">Attempt Timeline</h3>
              {!delivery.attempts?.length ? (
                <p className="text-xs text-slate-500">No attempts executed yet.</p>
              ) : (
                <ol className="space-y-3 border-l-2 border-slate-200 pl-4 text-xs">
                  {delivery.attempts.map((a) => (
                    <li key={a.attemptNumber} className="relative">
                      <span className="w-2.5 h-2.5 rounded-full bg-slate-800 absolute -left-[21px] top-1" />
                      <p className="text-slate-400">
                        {formatDateTime(a.startedAt)} · Attempt {a.attemptNumber}
                      </p>
                      <p className="text-slate-800 font-medium">
                        {a.outcome} {a.httpStatus ? `(HTTP ${a.httpStatus})` : ""} ·{" "}
                        {formatDuration(a.durationMs)}
                      </p>
                      {a.errorMessage && <p className="text-rose-600">{a.errorMessage}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">Safe Payload Preview</h3>
              {delivery.payloadPreview ? (
                <pre className="text-[11px] bg-slate-950 text-slate-100 rounded-lg p-3 overflow-x-auto max-h-80">
                  {JSON.stringify(delivery.payloadPreview, null, 2)}
                </pre>
              ) : (
                <p className="text-xs text-slate-500">Payload generated when delivery executes.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
