import { useState, useEffect } from "react";
import { Modal } from "../common/Modal.jsx";
import { Button } from "../common/Button.jsx";

const DEFAULT_VALUES = {
  name: "",
  description: "",
  url: "",
  method: "GET",
  expectedStatusCodes: "200",
  intervalSeconds: 60,
  timeoutMs: 5000,
  failureThreshold: 3,
  recoveryThreshold: 2,
  responseTimeThresholdMs: 1000,
  serviceName: "",
  enabled: true
};

export function UptimeMonitorForm({
  open,
  initialValue = null,
  availableServices = [],
  submitting = false,
  onClose,
  onSubmit
}) {
  const isEditing = Boolean(initialValue);
  const [form, setForm] = useState(DEFAULT_VALUES);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    if (initialValue) {
      setForm({
        name: initialValue.name || "",
        description: initialValue.description || "",
        url: initialValue.url || "",
        method: initialValue.method || "GET",
        expectedStatusCodes: (initialValue.expectedStatusCodes || [200]).join(", "),
        intervalSeconds: initialValue.intervalSeconds || 60,
        timeoutMs: initialValue.timeoutMs || 5000,
        failureThreshold: initialValue.failureThreshold || 3,
        recoveryThreshold: initialValue.recoveryThreshold || 2,
        responseTimeThresholdMs: initialValue.responseTimeThresholdMs || 1000,
        serviceName: initialValue.serviceName || "",
        enabled: initialValue.enabled !== false
      });
    } else {
      setForm(DEFAULT_VALUES);
    }
  }, [open, initialValue]);

  const setField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    const trimmedUrl = form.url.trim();
    if (!/^https?:\/\//i.test(trimmedUrl)) {
      setError("Target URL must start with http:// or https://");
      return;
    }

    const parsedCodes = form.expectedStatusCodes
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 100 && n <= 599);

    if (parsedCodes.length === 0) {
      setError("Provide at least one valid HTTP status code (100–599).");
      return;
    }

    const intervalSeconds = Number(form.intervalSeconds);
    const timeoutMs = Number(form.timeoutMs);
    if (timeoutMs >= intervalSeconds * 1000) {
      setError("Timeout must be smaller than the monitoring interval.");
      return;
    }

    const payload = {
      name: form.name.trim(),
      description: form.description.trim(),
      url: trimmedUrl,
      method: form.method,
      expectedStatusCodes: parsedCodes,
      intervalSeconds,
      timeoutMs,
      failureThreshold: Number(form.failureThreshold),
      recoveryThreshold: Number(form.recoveryThreshold),
      responseTimeThresholdMs: Number(form.responseTimeThresholdMs),
      serviceName: form.serviceName.trim() || null
    };

    if (!isEditing) {
      payload.enabled = form.enabled;
    }

    try {
      await onSubmit(payload);
    } catch (err) {
      setError(err?.message || "Unable to save monitor configuration.");
    }
  };

  return (
    <Modal
      open={open}
      title={isEditing ? "Edit Uptime Monitor" : "Create Uptime Monitor"}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="uptime-monitor-form" disabled={submitting}>
            {submitting ? "Saving..." : isEditing ? "Save Changes" : "Create Monitor"}
          </Button>
        </>
      }
    >
      <form id="uptime-monitor-form" onSubmit={handleSubmit} className="space-y-4">
        <p className="text-xs text-slate-500 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          Availability is measured from the TraceOps backend. Only public HTTP/HTTPS destinations on
          ports 80/443 are allowed in production (loopback, private IPs, and cloud metadata
          endpoints are blocked by SSRF policy).
        </p>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label htmlFor="mon-name" className="block text-xs font-medium text-slate-700 mb-1">
              Monitor Name
            </label>
            <input
              id="mon-name"
              required
              maxLength={120}
              value={form.name}
              onChange={(e) => setField("name", e.target.value)}
              placeholder="Payment Service Health"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="mon-url" className="block text-xs font-medium text-slate-700 mb-1">
              Target URL (HTTP/HTTPS)
            </label>
            <input
              id="mon-url"
              required
              value={form.url}
              onChange={(e) => setField("url", e.target.value)}
              placeholder="https://example.com/health"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
            />
          </div>

          <div>
            <label htmlFor="mon-method" className="block text-xs font-medium text-slate-700 mb-1">
              HTTP Method
            </label>
            <select
              id="mon-method"
              value={form.method}
              onChange={(e) => setField("method", e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="GET">GET</option>
              <option value="HEAD">HEAD</option>
            </select>
          </div>

          <div>
            <label htmlFor="mon-codes" className="block text-xs font-medium text-slate-700 mb-1">
              Expected Status Codes
            </label>
            <input
              id="mon-codes"
              required
              value={form.expectedStatusCodes}
              onChange={(e) => setField("expectedStatusCodes", e.target.value)}
              placeholder="200, 204"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="mon-interval" className="block text-xs font-medium text-slate-700 mb-1">
              Interval (seconds)
            </label>
            <input
              id="mon-interval"
              type="number"
              min={30}
              max={3600}
              required
              value={form.intervalSeconds}
              onChange={(e) => setField("intervalSeconds", e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="mon-timeout" className="block text-xs font-medium text-slate-700 mb-1">
              Timeout (ms)
            </label>
            <input
              id="mon-timeout"
              type="number"
              min={500}
              max={30000}
              required
              value={form.timeoutMs}
              onChange={(e) => setField("timeoutMs", e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="mon-fail-th" className="block text-xs font-medium text-slate-700 mb-1">
              Failure Threshold (checks)
            </label>
            <input
              id="mon-fail-th"
              type="number"
              min={1}
              max={20}
              required
              value={form.failureThreshold}
              onChange={(e) => setField("failureThreshold", e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="mon-rec-th" className="block text-xs font-medium text-slate-700 mb-1">
              Recovery Threshold (checks)
            </label>
            <input
              id="mon-rec-th"
              type="number"
              min={1}
              max={20}
              required
              value={form.recoveryThreshold}
              onChange={(e) => setField("recoveryThreshold", e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="mon-rt-th" className="block text-xs font-medium text-slate-700 mb-1">
              Slow Warning (ms)
            </label>
            <input
              id="mon-rt-th"
              type="number"
              min={50}
              max={30000}
              required
              value={form.responseTimeThresholdMs}
              onChange={(e) => setField("responseTimeThresholdMs", e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="mon-service" className="block text-xs font-medium text-slate-700 mb-1">
              Associated Service (optional)
            </label>
            <input
              id="mon-service"
              list="uptime-service-options"
              value={form.serviceName}
              onChange={(e) => setField("serviceName", e.target.value)}
              placeholder="payment-service"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <datalist id="uptime-service-options">
              {availableServices.map((svc) => (
                <option key={svc} value={svc} />
              ))}
            </datalist>
          </div>
        </div>

        {!isEditing && (
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setField("enabled", e.target.checked)}
              className="rounded border-slate-300"
            />
            Start monitoring immediately
          </label>
        )}
      </form>
    </Modal>
  );
}
