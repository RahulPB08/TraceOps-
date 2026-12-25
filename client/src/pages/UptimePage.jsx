import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import {
  Plus,
  RefreshCw,
  Radio,
  Play,
  Pause,
  Pencil,
  Trash2,
  Zap,
  AlertTriangle
} from "lucide-react";
import { AppShell } from "../components/layout/AppShell.jsx";
import {
  fetchUptimeOverviewRequest,
  fetchUptimeMonitorsRequest,
  createUptimeMonitorRequest,
  updateUptimeMonitorRequest,
  setUptimeMonitorStatusRequest,
  deleteUptimeMonitorRequest,
  runManualUptimeCheckRequest
} from "../api/uptime.api.js";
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
import { UptimeMonitorForm } from "../components/uptime/UptimeMonitorForm.jsx";
import { formatDuration, formatDateTime, formatNumber } from "../utils/format.js";
import {
  getUptimeStatusStyle,
  formatAvailabilityPercent,
  getCheckBarInfo
} from "../utils/uptime.js";

const POLL_INTERVAL_MS = 30000;

function UptimeStatusBadge({ status }) {
  const style = getUptimeStatusStyle(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium ${style.badgeClass}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${style.dotClass}`} aria-hidden="true" />
      {style.label}
    </span>
  );
}

export function UptimePage() {
  const { projectId } = useParams();
  const { notify } = useToast();

  const [range, setRange] = useState("24h");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [probingId, setProbingId] = useState(null);

  const { data, loading, error, reload } = useAsyncData(
    async () => {
      const [overview, list] = await Promise.all([
        fetchUptimeOverviewRequest(projectId, { range }),
        fetchUptimeMonitorsRequest(projectId, { status, search, page, limit: 20 })
      ]);
      return { overview, list };
    },
    [projectId, range, status, search, page],
    { pollIntervalMs: autoRefresh ? POLL_INTERVAL_MS : 0 }
  );

  const overview = data?.overview;
  const monitors = data?.list?.items || [];
  const pagination = data?.list?.pagination;

  const handleSave = async (payload) => {
    setSubmitting(true);
    try {
      if (editing) {
        await updateUptimeMonitorRequest(projectId, editing.id, payload);
        notify("Uptime monitor updated");
      } else {
        await createUptimeMonitorRequest(projectId, payload);
        notify("Uptime monitor created");
      }
      setFormOpen(false);
      setEditing(null);
      void reload();
    } catch (err) {
      throw new Error(extractErrorMessage(err, "Unable to save monitor."));
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggle = async (monitor) => {
    try {
      await setUptimeMonitorStatusRequest(projectId, monitor.id, !monitor.enabled);
      notify(monitor.enabled ? "Monitor paused" : "Monitor resumed");
      void reload();
    } catch (err) {
      notify(extractErrorMessage(err, "Unable to update monitor status."), "error");
    }
  };

  const handleManualCheck = async (monitor) => {
    setProbingId(monitor.id);
    try {
      const res = await runManualUptimeCheckRequest(projectId, monitor.id);
      notify(
        res.check.success
          ? `Diagnostic probe OK (HTTP ${res.check.statusCode}, ${res.check.responseTimeMs}ms)`
          : `Diagnostic probe failed: ${res.check.outcome}`
      );
      void reload();
    } catch (err) {
      notify(extractErrorMessage(err, "Manual probe failed."), "error");
    } finally {
      setProbingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    try {
      await deleteUptimeMonitorRequest(projectId, deleting.id);
      setDeleting(null);
      notify("Monitor deleted");
      void reload();
    } catch (err) {
      notify(extractErrorMessage(err, "Unable to delete monitor."), "error");
    }
  };

  const lowCoverage =
    overview &&
    overview.monitoringCoveragePercent !== null &&
    overview.monitoringCoveragePercent < 70 &&
    overview.enabledMonitors > 0;

  return (
    <AppShell
      title="Uptime Monitoring"
      subtitle="Active HTTP/HTTPS availability checks independent of SDK traffic"
      actions={
        <div className="flex items-center gap-2">
          <select
            aria-label="Select time range"
            value={range}
            onChange={(e) => setRange(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
          >
            <option value="1h">Last hour</option>
            <option value="24h">Last 24h</option>
            <option value="7d">Last 7 days</option>
          </select>
          <Button
            variant={autoRefresh ? "secondary" : "ghost"}
            size="sm"
            onClick={() => setAutoRefresh((prev) => !prev)}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${autoRefresh ? "text-emerald-600" : ""}`} />
            <span className="hidden sm:inline">{autoRefresh ? "Live (30s)" : "Paused"}</span>
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus className="w-4 h-4" />
            Add Monitor
          </Button>
        </div>
      }
    >
      {loading && <LoadingSpinner label="Loading uptime monitors..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}

      {!loading && !error && overview && (
        <div className="space-y-6">
          {lowCoverage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
              <span>
                Low monitoring coverage (
                {formatAvailabilityPercent(overview.monitoringCoveragePercent)}
                ). Observed availability reflects completed checks only, not continuous uptime.
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <MetricCard
              label="Total Monitors"
              value={formatNumber(overview.totalMonitors)}
              subtitle={`${overview.enabledMonitors} enabled · ${overview.pausedMonitors} paused`}
            />
            <MetricCard
              label="Endpoints Up"
              value={formatNumber(overview.upMonitors)}
              tone="success"
            />
            <MetricCard
              label="Down / Degraded"
              value={`${overview.downMonitors} / ${overview.degradedMonitors}`}
              subtitle={`${overview.pendingMonitors} pending · ${overview.unknownMonitors} unknown`}
              tone={
                overview.downMonitors > 0
                  ? "danger"
                  : overview.degradedMonitors > 0
                    ? "warning"
                    : "default"
              }
            />
            <MetricCard
              label="Observed Availability"
              value={formatAvailabilityPercent(overview.observedAvailabilityPercent)}
              subtitle={`Coverage: ${formatAvailabilityPercent(overview.monitoringCoveragePercent)}`}
            />
          </div>

          {overview.totalMonitors === 0 ? (
            <EmptyState
              icon={Radio}
              title="No uptime monitors configured"
              description="Register authorized HTTP/HTTPS health endpoints to actively monitor availability, latency, and automatic outages."
              action={
                <Button
                  onClick={() => {
                    setEditing(null);
                    setFormOpen(true);
                  }}
                >
                  Create First Monitor
                </Button>
              }
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  type="search"
                  aria-label="Search monitors"
                  placeholder="Search monitor name or URL..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm w-64"
                />
                <select
                  aria-label="Filter by status"
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    setPage(1);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  <option value="">All statuses</option>
                  {["up", "down", "degraded", "pending", "paused", "unknown"].map((s) => (
                    <option key={s} value={s}>
                      {getUptimeStatusStyle(s).label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Monitor</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Recent Checks</th>
                        <th className="px-4 py-3 text-right">Latency</th>
                        <th className="px-4 py-3">Last Check</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {monitors.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                            No monitors match the selected filters.
                          </td>
                        </tr>
                      ) : (
                        monitors.map((m) => (
                          <tr key={m.id} className="hover:bg-slate-50">
                            <td className="px-4 py-3">
                              <Link
                                to={`/projects/${projectId}/uptime/${m.id}`}
                                className="font-medium text-slate-900 hover:underline block"
                              >
                                {m.name}
                              </Link>
                              <span className="text-xs font-mono text-slate-500 block truncate max-w-xs">
                                {m.method} {m.url}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <UptimeStatusBadge status={m.effectiveStatus} />
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-0.5" aria-label="Recent checks">
                                {m.recentChecks?.length > 0 ? (
                                  m.recentChecks.map((chk, idx) => {
                                    const bar = getCheckBarInfo(chk);
                                    return (
                                      <span
                                        key={`${m.id}-${idx}`}
                                        title={bar.label}
                                        aria-label={bar.label}
                                        className={`w-2 h-5 rounded-sm ${bar.colorClass}`}
                                      />
                                    );
                                  })
                                ) : (
                                  <span className="text-xs text-slate-400">No checks yet</span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                              {m.lastResponseTimeMs !== null
                                ? formatDuration(m.lastResponseTimeMs)
                                : "—"}
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                              {m.lastCheckAt ? formatDateTime(m.lastCheckAt) : "—"}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleManualCheck(m)}
                                  disabled={probingId === m.id}
                                  title="Run diagnostic probe"
                                  aria-label={`Run probe for ${m.name}`}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-40"
                                >
                                  <Zap className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggle(m)}
                                  title={m.enabled ? "Pause monitor" : "Resume monitor"}
                                  aria-label={`${m.enabled ? "Pause" : "Resume"} ${m.name}`}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                                >
                                  {m.enabled ? (
                                    <Pause className="w-4 h-4" />
                                  ) : (
                                    <Play className="w-4 h-4" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditing(m);
                                    setFormOpen(true);
                                  }}
                                  title="Edit monitor"
                                  aria-label={`Edit ${m.name}`}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleting(m)}
                                  title="Delete monitor"
                                  aria-label={`Delete ${m.name}`}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {pagination && pagination.totalPages > 1 && (
                <Pagination
                  page={pagination.page}
                  totalPages={pagination.totalPages}
                  onPageChange={setPage}
                />
              )}
            </>
          )}
        </div>
      )}

      <UptimeMonitorForm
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
        title="Delete Uptime Monitor"
        onClose={() => setDeleting(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={handleDelete}>
              Delete Monitor
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          Stop monitoring <strong>{deleting?.name}</strong>? Any active availability incident will
          be closed as a configuration change, while historical incidents are preserved.
        </p>
      </Modal>
    </AppShell>
  );
}
