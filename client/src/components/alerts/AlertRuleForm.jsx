import { useState, useEffect } from "react";
import { Input } from "../common/Input.jsx";
import { Button } from "../common/Button.jsx";
import {
  METRIC_OPTIONS,
  OPERATOR_OPTIONS,
  getMetricMeta,
  formatMetricValue
} from "../../utils/alerts.js";
import { previewAlertRuleRequest } from "../../api/alerts.api.js";
import { extractErrorMessage } from "../../api/http.js";

const DEFAULT_VALUES = {
  name: "",
  description: "",
  scope: "service",
  serviceName: "",
  method: "POST",
  route: "",
  metric: "server_error_rate",
  operator: "gt",
  threshold: 5,
  recoveryThreshold: 3,
  windowSeconds: 300,
  evaluationIntervalSeconds: 30,
  minimumSamples: 20,
  consecutiveBreaches: 2,
  consecutiveRecoveries: 2,
  severity: "warning",
  enabled: true
};

export function AlertRuleForm({
  projectId,
  initialValues = null,
  availableServices = [],
  submitting = false,
  onSubmit,
  onCancel
}) {
  const [form, setForm] = useState(() => ({
    ...DEFAULT_VALUES,
    ...(initialValues || {})
  }));
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(null);
  const [previewing, setPreviewing] = useState(false);

  useEffect(() => {
    setForm({ ...DEFAULT_VALUES, ...(initialValues || {}) });
    setPreview(null);
    setError("");
  }, [initialValues]);

  const setField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setPreview(null);
  };

  const buildPayload = () => ({
    name: form.name.trim(),
    description: form.description.trim(),
    scope: form.scope,
    serviceName: form.scope === "project" ? null : form.serviceName.trim() || null,
    method: form.scope === "endpoint" ? form.method : null,
    route: form.scope === "endpoint" ? form.route.trim() || null : null,
    metric: form.metric,
    operator: form.operator,
    threshold: Number(form.threshold),
    recoveryThreshold: Number(form.recoveryThreshold),
    windowSeconds: Number(form.windowSeconds),
    evaluationIntervalSeconds: Number(form.evaluationIntervalSeconds),
    minimumSamples: Number(form.minimumSamples),
    consecutiveBreaches: Number(form.consecutiveBreaches),
    consecutiveRecoveries: Number(form.consecutiveRecoveries),
    severity: form.severity,
    enabled: Boolean(form.enabled)
  });

  const validateClientSide = (payload) => {
    if ((payload.scope === "service" || payload.scope === "endpoint") && !payload.serviceName) {
      return "Service name is required for service and endpoint scopes.";
    }
    if (payload.scope === "endpoint" && !payload.route) {
      return "Normalized route is required for endpoint scope.";
    }
    if (
      payload.metric === "request_count" &&
      (payload.operator === "lt" || payload.operator === "lte")
    ) {
      return "Less-than operators are not supported for request_count because zero requests are treated as insufficient data. Use Uptime Monitoring to detect offline endpoints.";
    }
    if (
      payload.metric === "server_error_rate" &&
      (payload.threshold > 100 || payload.recoveryThreshold > 100)
    ) {
      return "Server error rate thresholds must be between 0 and 100.";
    }
    if (
      (payload.operator === "gt" || payload.operator === "gte") &&
      payload.recoveryThreshold > payload.threshold
    ) {
      return "Recovery threshold must be less than or equal to trigger threshold.";
    }
    if (
      (payload.operator === "lt" || payload.operator === "lte") &&
      payload.recoveryThreshold < payload.threshold
    ) {
      return "Recovery threshold must be greater than or equal to trigger threshold.";
    }
    return "";
  };

  const handlePreview = async () => {
    const payload = buildPayload();
    const validationError = validateClientSide(payload);
    if (validationError) {
      setError(validationError);
      return;
    }

    setError("");
    setPreviewing(true);
    try {
      const result = await previewAlertRuleRequest(projectId, {
        scope: payload.scope,
        serviceName: payload.serviceName,
        method: payload.method,
        route: payload.route,
        metric: payload.metric,
        operator: payload.operator,
        threshold: payload.threshold,
        recoveryThreshold: payload.recoveryThreshold,
        windowSeconds: payload.windowSeconds,
        minimumSamples: payload.minimumSamples
      });
      setPreview(result);
    } catch (err) {
      setError(extractErrorMessage(err, "Unable to preview rule."));
    } finally {
      setPreviewing(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const payload = buildPayload();
    const validationError = validateClientSide(payload);
    if (validationError) {
      setError(validationError);
      return;
    }

    setError("");
    try {
      await onSubmit(payload);
    } catch (err) {
      setError(extractErrorMessage(err, "Unable to save alert rule."));
    }
  };

  const metricMeta = getMetricMeta(form.metric);

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && (
        <div
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
          role="alert"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Input
          label="Rule Name"
          required
          minLength={2}
          maxLength={120}
          value={form.name}
          onChange={(e) => setField("name", e.target.value)}
          placeholder="e.g. High payment error rate"
        />

        <div className="flex flex-col gap-1.5">
          <label htmlFor="rule-severity" className="text-sm font-medium text-slate-700">
            Severity
          </label>
          <select
            id="rule-severity"
            value={form.severity}
            onChange={(e) => setField("severity", e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="warning">Warning</option>
            <option value="critical">Critical</option>
          </select>
        </div>
      </div>

      <Input
        label="Description (optional)"
        maxLength={500}
        value={form.description}
        onChange={(e) => setField("description", e.target.value)}
        placeholder="Explain what this rule guards against"
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="rule-scope" className="text-sm font-medium text-slate-700">
            Scope
          </label>
          <select
            id="rule-scope"
            value={form.scope}
            onChange={(e) => setField("scope", e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="project">Entire project</option>
            <option value="service">Specific service</option>
            <option value="endpoint">Specific endpoint</option>
          </select>
        </div>

        {(form.scope === "service" || form.scope === "endpoint") && (
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Input
              label="Service Name"
              list="traceops-services-datalist"
              value={form.serviceName || ""}
              onChange={(e) => setField("serviceName", e.target.value)}
              placeholder="Select or type an observed service name"
            />
            <datalist id="traceops-services-datalist">
              {availableServices.map((svc) => (
                <option key={svc} value={svc} />
              ))}
            </datalist>
          </div>
        )}
      </div>

      {form.scope === "endpoint" && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="rule-method" className="text-sm font-medium text-slate-700">
              HTTP Method
            </label>
            <select
              id="rule-method"
              value={form.method || "GET"}
              onChange={(e) => setField("method", e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <Input
              label="Normalized Route"
              value={form.route || ""}
              onChange={(e) => setField("route", e.target.value)}
              placeholder="/api/orders"
            />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="rule-metric" className="text-sm font-medium text-slate-700">
            Metric
          </label>
          <select
            id="rule-metric"
            value={form.metric}
            onChange={(e) => setField("metric", e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            {METRIC_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label} ({opt.unit})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="rule-operator" className="text-sm font-medium text-slate-700">
            Condition
          </label>
          <select
            id="rule-operator"
            value={form.operator}
            onChange={(e) => setField("operator", e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            {OPERATOR_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Input
          label={`Trigger (${metricMeta.unit})`}
          type="number"
          step="any"
          min="0"
          required
          value={form.threshold}
          onChange={(e) => setField("threshold", e.target.value)}
        />
        <Input
          label={`Recovery (${metricMeta.unit})`}
          type="number"
          step="any"
          min="0"
          required
          value={form.recoveryThreshold}
          onChange={(e) => setField("recoveryThreshold", e.target.value)}
        />
        <Input
          label="Window (sec)"
          type="number"
          min="60"
          max="86400"
          required
          value={form.windowSeconds}
          onChange={(e) => setField("windowSeconds", e.target.value)}
        />
        <Input
          label="Interval (sec)"
          type="number"
          min="15"
          max="3600"
          required
          value={form.evaluationIntervalSeconds}
          onChange={(e) => setField("evaluationIntervalSeconds", e.target.value)}
        />
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Input
          label="Min Samples"
          type="number"
          min="1"
          required
          value={form.minimumSamples}
          onChange={(e) => setField("minimumSamples", e.target.value)}
          hint="Prevents noisy low-traffic alerts"
        />
        <Input
          label="Consecutive Breaches"
          type="number"
          min="1"
          max="20"
          required
          value={form.consecutiveBreaches}
          onChange={(e) => setField("consecutiveBreaches", e.target.value)}
        />
        <Input
          label="Consecutive Recoveries"
          type="number"
          min="1"
          max="20"
          required
          value={form.consecutiveRecoveries}
          onChange={(e) => setField("consecutiveRecoveries", e.target.value)}
        />
      </div>

      <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
        <input
          type="checkbox"
          checked={Boolean(form.enabled)}
          onChange={(e) => setField("enabled", e.target.checked)}
          className="rounded border-slate-300"
        />
        Enable rule immediately after saving
      </label>

      {preview && (
        <div
          className={`rounded-lg border p-3 text-xs space-y-1 ${
            !preview.sufficientData
              ? "border-slate-200 bg-slate-50 text-slate-700"
              : preview.conditionMet
                ? "border-rose-200 bg-rose-50 text-rose-800"
                : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
          role="status"
        >
          <p className="font-semibold">
            Preview Result:{" "}
            {!preview.sufficientData
              ? "Insufficient Data"
              : preview.conditionMet
                ? "Condition Currently Breached"
                : "Currently Healthy"}
          </p>
          <p>
            Observed: <strong>{formatMetricValue(preview.calculatedValue, preview.metric)}</strong>{" "}
            · Samples: <strong>{preview.sampleCount}</strong> (min {preview.minimumSamples})
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
        <Button variant="secondary" onClick={handlePreview} disabled={previewing}>
          {previewing ? "Previewing..." : "Preview Against Recent Data"}
        </Button>

        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? "Saving..." : initialValues ? "Save Changes" : "Create Rule"}
          </Button>
        </div>
      </div>
    </form>
  );
}
