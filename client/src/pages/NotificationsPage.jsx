import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { Plus, Webhook, Send, Play, Pause, Pencil, Trash2, RotateCw } from "lucide-react";
import { AppShell } from "../components/layout/AppShell.jsx";
import {
  fetchNotificationIntegrationsRequest,
  createNotificationIntegrationRequest,
  updateNotificationIntegrationRequest,
  setNotificationIntegrationStatusRequest,
  deleteNotificationIntegrationRequest,
  testNotificationIntegrationRequest,
  fetchNotificationOverviewRequest,
  fetchNotificationDeliveriesRequest,
  retryNotificationDeliveryRequest
} from "../api/notifications.api.js";
import { extractErrorMessage } from "../api/http.js";
import { useAsyncData } from "../hooks/useAsyncData.js";
import { useToast } from "../context/ToastContext.jsx";
import { MetricCard } from "../components/common/MetricCard.jsx";
import { Button } from "../components/common/Button.jsx";
import { Modal } from "../components/common/Modal.jsx";
import { Pagination } from "../components/common/Pagination.jsx";
import { LoadingSpinner } from "../components/common/LoadingSpinner.jsx";
import { ErrorState } from "../components/common/ErrorState.jsx";
import { EmptyState } from "../components/common/EmptyState.jsx";
import { NotificationIntegrationForm } from "../components/notifications/NotificationIntegrationForm.jsx";
import { formatDateTime, formatNumber } from "../utils/format.js";
import {
  PROVIDER_LABELS,
  EVENT_TYPE_LABELS,
  getDeliveryStatusStyle,
  getIntegrationHealthStyle
} from "../utils/notifications.js";

export function NotificationsPage() {
  const { projectId } = useParams();
  const { notify } = useToast();

  const [tab, setTab] = useState("integrations");
  const [range, setRange] = useState("7d");
  const [statusFilter, setStatusFilter] = useState("");
  const [providerFilter, setProviderFilter] = useState("");
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [testingId, setTestingId] = useState(null);

  const { data, loading, error, reload } = useAsyncData(
    async () => {
      const [overview, integrations, deliveries] = await Promise.all([
        fetchNotificationOverviewRequest(projectId, { range }),
        fetchNotificationIntegrationsRequest(projectId),
        fetchNotificationDeliveriesRequest(projectId, {
          range,
          status: statusFilter,
          provider: providerFilter,
          page,
          limit: 20
        })
      ]);
      return { overview, integrations, deliveries };
    },
    [projectId, range, statusFilter, providerFilter, page],
    { pollIntervalMs: 30000 }
  );

  const overview = data?.overview;
  const integrations = data?.integrations || [];
  const deliveryList = data?.deliveries;

  const handleSave = async (payload) => {
    setSubmitting(true);
    try {
      if (editing) {
        await updateNotificationIntegrationRequest(projectId, editing.id, payload);
        notify("Integration updated");
      } else {
        await createNotificationIntegrationRequest(projectId, payload);
        notify("Integration created");
      }
      setFormOpen(false);
      setEditing(null);
      void reload();
    } catch (err) {
      throw new Error(extractErrorMessage(err, "Unable to save integration."));
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggle = async (integration) => {
    try {
      await setNotificationIntegrationStatusRequest(
        projectId,
        integration.id,
        !integration.enabled
      );
      notify(integration.enabled ? "Integration disabled" : "Integration enabled");
      void reload();
    } catch (err) {
      notify(extractErrorMessage(err, "Unable to update integration status."), "error");
    }
  };

  const handleTest = async (integration) => {
    setTestingId(integration.id);
    try {
      const res = await testNotificationIntegrationRequest(projectId, integration.id);
      if (res.success) {
        notify(`Test accepted by provider (HTTP ${res.httpStatus}, ${res.durationMs}ms)`);
      } else {
        notify(`Test failed: ${res.errorMessage || res.outcome}`, "error");
      }
      void reload();
    } catch (err) {
      notify(extractErrorMessage(err, "Unable to send test notification."), "error");
    } finally {
      setTestingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    try {
      await deleteNotificationIntegrationRequest(projectId, deleting.id);
      setDeleting(null);
      notify("Integration deleted");
      void reload();
    } catch (err) {
      notify(extractErrorMessage(err, "Unable to delete integration."), "error");
    }
  };

  const handleManualRetry = async (delivery) => {
    try {
      await retryNotificationDeliveryRequest(projectId, delivery.id);
      notify("Retry queued (may deliver a duplicate if receiver previously accepted it)");
      void reload();
    } catch (err) {
      notify(extractErrorMessage(err, "Unable to retry delivery."), "error");
    }
  };

  return (
    <AppShell
      title="Notifications"
      subtitle="Automated Slack, Discord, and signed custom webhook delivery"
      actions={
        <div className="flex items-center gap-2">
          <select
            aria-label="Select time range"
            value={range}
            onChange={(e) => setRange(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="1h">Last hour</option>
            <option value="24h">Last 24h</option>
            <option value="7d">Last 7 days</option>
          </select>
          <Button
            size="sm"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus className="w-4 h-4" />
            Add Integration
          </Button>
        </div>
      }
    >
      {loading && <LoadingSpinner label="Loading notifications..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}

      {!loading && !error && overview && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
            <MetricCard
              label="Delivered"
              value={formatNumber(overview.deliveredNotifications)}
              tone="success"
            />
            <MetricCard label="Pending" value={formatNumber(overview.pendingDeliveries)} />
            <MetricCard
              label="Scheduled Retries"
              value={formatNumber(overview.scheduledRetries)}
              tone={overview.scheduledRetries > 0 ? "warning" : "default"}
            />
            <MetricCard
              label="Failed"
              value={formatNumber(overview.failedNotifications)}
              tone={overview.failedNotifications > 0 ? "danger" : "default"}
            />
            <MetricCard
              label="Success Rate"
              value={
                overview.deliverySuccessRatePercent !== null
                  ? `${overview.deliverySuccessRatePercent}%`
                  : "—"
              }
              subtitle={`${overview.enabledIntegrations}/${overview.totalIntegrations} enabled`}
            />
          </div>

          <div className="flex items-center gap-2 border-b border-slate-200">
            {[
              { id: "integrations", label: `Integrations (${integrations.length})` },
              {
                id: "deliveries",
                label: `Delivery History (${deliveryList?.pagination?.totalItems || 0})`
              }
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-2 text-sm font-medium border-b-2 transition-colors ${
                  tab === t.id
                    ? "border-slate-900 text-slate-900"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === "integrations" &&
            (integrations.length === 0 ? (
              <EmptyState
                icon={Webhook}
                title="No notification integrations configured"
                description="Add a Slack, Discord, or signed Custom Webhook integration to receive automated incident alerts."
                action={
                  <Button
                    onClick={() => {
                      setEditing(null);
                      setFormOpen(true);
                    }}
                  >
                    Add First Integration
                  </Button>
                }
              />
            ) : (
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Integration</th>
                        <th className="px-4 py-3">Provider</th>
                        <th className="px-4 py-3">Health</th>
                        <th className="px-4 py-3">Filters</th>
                        <th className="px-4 py-3">Last Delivery</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {integrations.map((intg) => {
                        const health = getIntegrationHealthStyle(intg.healthStatus);
                        return (
                          <tr key={intg.id} className="hover:bg-slate-50">
                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-900">{intg.name}</p>
                              <p className="text-xs font-mono text-slate-500">
                                {intg.destinationPreview}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-slate-700">
                              {PROVIDER_LABELS[intg.provider] || intg.provider}
                              {intg.hasSigningSecret && (
                                <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                                  HMAC
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-medium ${health.badgeClass}`}
                              >
                                {health.label}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-600">
                              <p>{intg.eventTypes.map((e) => EVENT_TYPE_LABELS[e]).join(", ")}</p>
                              <p className="text-slate-400">
                                ≥ {intg.minimumSeverity} ·{" "}
                                {intg.serviceNames.length > 0
                                  ? intg.serviceNames.join(", ")
                                  : "All services"}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                              {intg.lastSuccessfulDeliveryAt
                                ? formatDateTime(intg.lastSuccessfulDeliveryAt)
                                : "—"}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleTest(intg)}
                                  disabled={testingId === intg.id}
                                  title="Send test notification"
                                  aria-label={`Test ${intg.name}`}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-40"
                                >
                                  <Send className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggle(intg)}
                                  title={intg.enabled ? "Disable" : "Enable"}
                                  aria-label={`${intg.enabled ? "Disable" : "Enable"} ${intg.name}`}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                                >
                                  {intg.enabled ? (
                                    <Pause className="w-4 h-4" />
                                  ) : (
                                    <Play className="w-4 h-4" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditing(intg);
                                    setFormOpen(true);
                                  }}
                                  title="Edit"
                                  aria-label={`Edit ${intg.name}`}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleting(intg)}
                                  title="Delete"
                                  aria-label={`Delete ${intg.name}`}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}

          {tab === "deliveries" && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2.5">
                <select
                  aria-label="Filter by provider"
                  value={providerFilter}
                  onChange={(e) => {
                    setProviderFilter(e.target.value);
                    setPage(1);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  <option value="">All providers</option>
                  {Object.entries(PROVIDER_LABELS).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter by delivery status"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPage(1);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  <option value="">All statuses</option>
                  {[
                    "delivered",
                    "pending",
                    "processing",
                    "retry_scheduled",
                    "failed",
                    "cancelled"
                  ].map((s) => (
                    <option key={s} value={s}>
                      {getDeliveryStatusStyle(s).label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Event / Incident</th>
                        <th className="px-4 py-3">Integration</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Attempts</th>
                        <th className="px-4 py-3">Last Attempt</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {!deliveryList?.items?.length ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                            No notification deliveries recorded in this window.
                          </td>
                        </tr>
                      ) : (
                        deliveryList.items.map((d) => {
                          const st = getDeliveryStatusStyle(d.status);
                          return (
                            <tr key={d.id} className="hover:bg-slate-50">
                              <td className="px-4 py-3">
                                <Link
                                  to={`/projects/${projectId}/notifications/deliveries/${d.id}`}
                                  className="font-medium text-slate-900 hover:underline block"
                                >
                                  {EVENT_TYPE_LABELS[d.eventType] || d.eventType}
                                </Link>
                                <span className="text-xs text-slate-500">{d.incidentTitle}</span>
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-700">
                                {d.integrationName} ({PROVIDER_LABELS[d.provider] || d.provider})
                              </td>
                              <td className="px-4 py-3">
                                <span
                                  className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-medium ${st.badgeClass}`}
                                >
                                  {st.label}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                                {d.attemptCount}/{d.maxAttempts}
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                                {d.lastAttemptAt ? formatDateTime(d.lastAttemptAt) : "—"}
                              </td>
                              <td className="px-4 py-3 text-right">
                                {d.status === "failed" && (
                                  <button
                                    type="button"
                                    onClick={() => handleManualRetry(d)}
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-100"
                                  >
                                    <RotateCw className="w-3 h-3" />
                                    Retry
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {deliveryList?.pagination?.totalPages > 1 && (
                <Pagination
                  page={deliveryList.pagination.page}
                  totalPages={deliveryList.pagination.totalPages}
                  onPageChange={setPage}
                />
              )}
            </div>
          )}
        </div>
      )}

      <NotificationIntegrationForm
        open={formOpen}
        initialValue={editing}
        submitting={submitting}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSubmit={handleSave}
      />

      <Modal
        open={Boolean(deleting)}
        title="Delete Notification Integration"
        onClose={() => setDeleting(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={handleDelete}>
              Delete Integration
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          Delete <strong>{deleting?.name}</strong>? Any pending deliveries will be cancelled while
          historical delivery records remain preserved.
        </p>
      </Modal>
    </AppShell>
  );
}
