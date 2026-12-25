import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { Plus, Pencil, Trash2, Power, BellRing } from "lucide-react";
import { AppShell } from "../components/layout/AppShell.jsx";
import {
  listAlertRulesRequest,
  createAlertRuleRequest,
  updateAlertRuleRequest,
  toggleAlertRuleStatusRequest,
  deleteAlertRuleRequest
} from "../api/alerts.api.js";
import { fetchOverviewRequest } from "../api/analytics.api.js";
import { extractErrorMessage } from "../api/http.js";
import { useAsyncData } from "../hooks/useAsyncData.js";
import { useToast } from "../context/ToastContext.jsx";
import { AlertRuleForm } from "../components/alerts/AlertRuleForm.jsx";
import { DataTable } from "../components/common/DataTable.jsx";
import { Modal } from "../components/common/Modal.jsx";
import { Button } from "../components/common/Button.jsx";
import { Pagination } from "../components/common/Pagination.jsx";
import { LoadingSpinner } from "../components/common/LoadingSpinner.jsx";
import { ErrorState } from "../components/common/ErrorState.jsx";
import { EmptyState } from "../components/common/EmptyState.jsx";
import { formatDateTime } from "../utils/format.js";
import {
  getMetricMeta,
  getOperatorSymbol,
  formatMetricValue,
  getSeverityTone
} from "../utils/alerts.js";

export function AlertRulesPage() {
  const { projectId } = useParams();
  const { notify } = useToast();

  const [enabledFilter, setEnabledFilter] = useState("");
  const [severityFilter, setSeverityFilter] = useState("");
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editingRule, setEditingRule] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [deletingRule, setDeletingRule] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const { data: overviewData } = useAsyncData(
    () => fetchOverviewRequest(projectId, { range: "7d" }),
    [projectId]
  );

  const { data, loading, error, reload } = useAsyncData(
    () =>
      listAlertRulesRequest(projectId, {
        enabled: enabledFilter,
        severity: severityFilter,
        page,
        limit: 20
      }),
    [projectId, enabledFilter, severityFilter, page]
  );

  const availableServices = overviewData?.services || [];

  const handleSave = async (payload) => {
    setSubmitting(true);
    try {
      if (editingRule) {
        await updateAlertRuleRequest(projectId, editingRule.id, payload);
        notify("Alert rule updated");
      } else {
        await createAlertRuleRequest(projectId, payload);
        notify("Alert rule created");
      }
      setFormOpen(false);
      setEditingRule(null);
      void reload();
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggle = async (rule) => {
    try {
      await toggleAlertRuleStatusRequest(projectId, rule.id, !rule.enabled);
      notify(rule.enabled ? "Rule disabled" : "Rule enabled");
      void reload();
    } catch (err) {
      notify(extractErrorMessage(err, "Unable to update rule status."), "error");
    }
  };

  const handleDelete = async () => {
    if (!deletingRule) return;
    setDeleting(true);
    try {
      await deleteAlertRuleRequest(projectId, deletingRule.id);
      notify("Alert rule deleted (historical incidents preserved)");
      setDeletingRule(null);
      void reload();
    } catch (err) {
      notify(extractErrorMessage(err, "Unable to delete rule."), "error");
    } finally {
      setDeleting(false);
    }
  };

  const columns = [
    {
      key: "name",
      label: "Rule",
      render: (row) => (
        <div className="min-w-0">
          <p className="font-semibold text-slate-900 truncate">{row.name}</p>
          <p className="text-xs text-slate-500 font-mono truncate">
            {row.scope === "project"
              ? "Entire project"
              : row.scope === "service"
                ? row.serviceName
                : `${row.serviceName} · ${row.method} ${row.route}`}
          </p>
        </div>
      )
    },
    {
      key: "condition",
      label: "Condition",
      render: (row) => (
        <span className="text-xs text-slate-800 whitespace-nowrap">
          {getMetricMeta(row.metric).label} {getOperatorSymbol(row.operator)}{" "}
          <strong>{formatMetricValue(row.threshold, row.metric)}</strong>
          <span className="block text-[11px] text-slate-500">
            Recover: {formatMetricValue(row.recoveryThreshold, row.metric)} · {row.windowSeconds}s /{" "}
            {row.evaluationIntervalSeconds}s
          </span>
        </span>
      )
    },
    {
      key: "severity",
      label: "Severity",
      render: (row) => (
        <span
          className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-semibold capitalize ${getSeverityTone(row.severity)}`}
        >
          {row.severity}
        </span>
      )
    },
    {
      key: "evaluation",
      label: "Latest Evaluation",
      render: (row) => {
        const state = row.evaluationState || {};
        return (
          <div className="text-xs">
            <p className="font-medium text-slate-800 tabular-nums">
              {formatMetricValue(state.lastMetricValue, row.metric)}{" "}
              <span className="text-slate-400 font-normal">
                ({state.evaluationStatus || "pending"})
              </span>
            </p>
            <p className="text-[11px] text-slate-400">
              {state.lastEvaluatedAt ? formatDateTime(state.lastEvaluatedAt) : "Not yet evaluated"}
            </p>
          </div>
        );
      }
    },
    {
      key: "enabled",
      label: "Status",
      render: (row) => (
        <span
          className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-semibold ${
            row.enabled
              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
              : "bg-slate-100 text-slate-600 border-slate-200"
          }`}
        >
          {row.enabled ? "Enabled" : "Disabled"}
        </span>
      )
    },
    {
      key: "actions",
      label: "Actions",
      render: (row) => (
        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setEditingRule(row);
              setFormOpen(true);
            }}
            aria-label={`Edit ${row.name}`}
          >
            <Pencil className="w-3.5 h-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => handleToggle(row)}
            aria-label={row.enabled ? `Disable ${row.name}` : `Enable ${row.name}`}
            title={row.enabled ? "Disable rule" : "Enable rule"}
          >
            <Power
              className={`w-3.5 h-3.5 ${row.enabled ? "text-emerald-600" : "text-slate-400"}`}
            />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setDeletingRule(row)}
            aria-label={`Delete ${row.name}`}
          >
            <Trash2 className="w-3.5 h-3.5 text-rose-600" />
          </Button>
        </div>
      )
    }
  ];

  return (
    <AppShell
      title="Alert Rules"
      subtitle="Configure automatic threshold evaluation and hysteresis recovery policies"
      actions={
        <div className="flex items-center gap-2">
          <Link to={`/projects/${projectId}/incidents`}>
            <Button variant="secondary" size="sm">
              View Incidents
            </Button>
          </Link>
          <Button
            size="sm"
            onClick={() => {
              setEditingRule(null);
              setFormOpen(true);
            }}
          >
            <Plus className="w-4 h-4" />
            New Rule
          </Button>
        </div>
      }
    >
      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <select
          aria-label="Filter by rule status"
          value={enabledFilter}
          onChange={(e) => {
            setEnabledFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700"
        >
          <option value="">All statuses</option>
          <option value="true">Enabled only</option>
          <option value="false">Disabled only</option>
        </select>

        <select
          aria-label="Filter by severity"
          value={severityFilter}
          onChange={(e) => {
            setSeverityFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700"
        >
          <option value="">All severities</option>
          <option value="critical">Critical</option>
          <option value="warning">Warning</option>
        </select>
      </div>

      {loading && <LoadingSpinner label="Loading alert rules..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}
      {!loading && !error && data && data.items.length === 0 && (
        <EmptyState
          icon={BellRing}
          title="No alert rules configured"
          description="Create an alert rule to automatically detect elevated error rates, slow endpoints, or high latency."
          action={
            <Button
              onClick={() => {
                setEditingRule(null);
                setFormOpen(true);
              }}
            >
              <Plus className="w-4 h-4" />
              Create Alert Rule
            </Button>
          }
        />
      )}
      {!loading && !error && data && data.items.length > 0 && (
        <div className="space-y-4">
          <DataTable columns={columns} rows={data.items} getRowKey={(row) => row.id} />
          <Pagination
            page={data.pagination.page}
            totalPages={data.pagination.totalPages}
            totalItems={data.pagination.totalItems}
            onPageChange={setPage}
          />
        </div>
      )}

      <Modal
        open={formOpen}
        title={editingRule ? "Edit Alert Rule" : "Create Alert Rule"}
        maxWidth="max-w-2xl"
        onClose={() => {
          setFormOpen(false);
          setEditingRule(null);
        }}
      >
        <AlertRuleForm
          projectId={projectId}
          initialValues={editingRule}
          availableServices={availableServices}
          submitting={submitting}
          onSubmit={handleSave}
          onCancel={() => {
            setFormOpen(false);
            setEditingRule(null);
          }}
        />
      </Modal>

      <Modal
        open={Boolean(deletingRule)}
        title="Delete Alert Rule?"
        onClose={() => setDeletingRule(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeletingRule(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={handleDelete} disabled={deleting}>
              {deleting ? "Deleting..." : "Delete Rule"}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          Delete <strong>{deletingRule?.name}</strong>? Any active incident for this rule will be
          closed as a configuration change, and historical incidents will be preserved.
        </p>
      </Modal>
    </AppShell>
  );
}
