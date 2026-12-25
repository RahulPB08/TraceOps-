import { useState, useEffect } from "react";
import { Modal } from "../common/Modal.jsx";
import { Button } from "../common/Button.jsx";
import { EVENT_TYPE_LABELS } from "../../utils/notifications.js";

const DEFAULT_FORM = {
  name: "",
  description: "",
  provider: "slack",
  webhookUrl: "",
  signingSecret: "",
  eventTypes: ["incident.created", "incident.resolved"],
  minimumSeverity: "warning",
  serviceNamesText: "",
  sourceTypes: ["alert_rule", "uptime_monitor"],
  enabled: true
};

function generateClientSecret() {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return `whsec_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export function NotificationIntegrationForm({
  open,
  initialValue = null,
  submitting = false,
  onClose,
  onSubmit
}) {
  const isEditing = Boolean(initialValue);
  const [form, setForm] = useState(DEFAULT_FORM);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    if (initialValue) {
      // Never prepopulate decrypted secrets when editing.
      setForm({
        name: initialValue.name || "",
        description: initialValue.description || "",
        provider: initialValue.provider || "slack",
        webhookUrl: "",
        signingSecret: "",
        eventTypes: initialValue.eventTypes || ["incident.created"],
        minimumSeverity: initialValue.minimumSeverity || "warning",
        serviceNamesText: (initialValue.serviceNames || []).join(", "),
        sourceTypes: initialValue.sourceTypes || ["alert_rule", "uptime_monitor"],
        enabled: initialValue.enabled !== false
      });
    } else {
      setForm(DEFAULT_FORM);
    }
  }, [open, initialValue]);

  const setField = (key, val) => setForm((prev) => ({ ...prev, [key]: val }));

  const toggleArrayValue = (key, value) => {
    setForm((prev) => {
      const current = prev[key];
      const next = current.includes(value)
        ? current.filter((v) => v !== value)
        : [...current, value];
      return { ...prev, [key]: next };
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (!isEditing && !/^https?:\/\//i.test(form.webhookUrl.trim())) {
      setError("Webhook URL must start with https:// (or http:// in local development).");
      return;
    }
    if (isEditing && form.webhookUrl.trim() && !/^https?:\/\//i.test(form.webhookUrl.trim())) {
      setError("Replacement webhook URL must start with https:// (or http:// in local dev).");
      return;
    }
    if (form.eventTypes.length === 0) {
      setError("Select at least one notification event type.");
      return;
    }

    const serviceNames = form.serviceNamesText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const payload = {
      name: form.name.trim(),
      description: form.description.trim(),
      eventTypes: form.eventTypes,
      minimumSeverity: form.minimumSeverity,
      serviceNames,
      sourceTypes: form.sourceTypes
    };

    if (!isEditing) {
      payload.provider = form.provider;
      payload.webhookUrl = form.webhookUrl.trim();
      payload.enabled = form.enabled;
      if (form.provider === "custom_webhook" && form.signingSecret.trim()) {
        payload.signingSecret = form.signingSecret.trim();
      }
    } else {
      if (form.webhookUrl.trim()) {
        payload.webhookUrl = form.webhookUrl.trim();
      }
      if (form.provider === "custom_webhook" && form.signingSecret.trim()) {
        payload.signingSecret = form.signingSecret.trim();
      }
    }

    try {
      await onSubmit(payload);
    } catch (err) {
      setError(err?.message || "Unable to save notification integration.");
    }
  };

  return (
    <Modal
      open={open}
      title={isEditing ? "Edit Notification Integration" : "Add Notification Integration"}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="notif-integration-form" disabled={submitting}>
            {submitting ? "Saving..." : isEditing ? "Save Changes" : "Create Integration"}
          </Button>
        </>
      }
    >
      <form id="notif-integration-form" onSubmit={handleSubmit} className="space-y-4">
        <p className="text-xs text-slate-500 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          Webhook URLs and signing secrets are encrypted at rest with AES-256-GCM and are never
          returned by TraceOps read APIs.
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
            <label htmlFor="ni-name" className="block text-xs font-medium text-slate-700 mb-1">
              Integration Name
            </label>
            <input
              id="ni-name"
              required
              maxLength={120}
              value={form.name}
              onChange={(e) => setField("name", e.target.value)}
              placeholder="Production Slack Alerts"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="ni-provider" className="block text-xs font-medium text-slate-700 mb-1">
              Provider
            </label>
            <select
              id="ni-provider"
              value={form.provider}
              disabled={isEditing}
              onChange={(e) => setField("provider", e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100"
            >
              <option value="slack">Slack</option>
              <option value="discord">Discord</option>
              <option value="custom_webhook">Custom Webhook</option>
            </select>
          </div>

          <div>
            <label htmlFor="ni-severity" className="block text-xs font-medium text-slate-700 mb-1">
              Minimum Severity
            </label>
            <select
              id="ni-severity"
              value={form.minimumSeverity}
              onChange={(e) => setField("minimumSeverity", e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="warning">Warning & Critical</option>
              <option value="critical">Critical only</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="ni-url" className="block text-xs font-medium text-slate-700 mb-1">
              Webhook URL {isEditing ? "(leave blank to keep existing)" : ""}
            </label>
            <input
              id="ni-url"
              type="password"
              autoComplete="off"
              required={!isEditing}
              value={form.webhookUrl}
              onChange={(e) => setField("webhookUrl", e.target.value)}
              placeholder={
                form.provider === "slack"
                  ? "https://hooks.slack.com/services/..."
                  : form.provider === "discord"
                    ? "https://discord.com/api/webhooks/..."
                    : "https://your-service.example/webhook"
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
            />
          </div>

          {form.provider === "custom_webhook" && (
            <div className="sm:col-span-2">
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="ni-secret" className="block text-xs font-medium text-slate-700">
                  Signing Secret (HMAC-SHA256, optional)
                </label>
                <button
                  type="button"
                  onClick={() => setField("signingSecret", generateClientSecret())}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900 underline"
                >
                  Generate secret
                </button>
              </div>
              <input
                id="ni-secret"
                type="password"
                autoComplete="off"
                value={form.signingSecret}
                onChange={(e) => setField("signingSecret", e.target.value)}
                placeholder={isEditing ? "Leave blank to keep existing" : "whsec_..."}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
          )}

          <div className="sm:col-span-2">
            <label htmlFor="ni-services" className="block text-xs font-medium text-slate-700 mb-1">
              Service Filter (comma-separated; blank = all services)
            </label>
            <input
              id="ni-services"
              value={form.serviceNamesText}
              onChange={(e) => setField("serviceNamesText", e.target.value)}
              placeholder="payment-service, inventory-service"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <fieldset className="space-y-1.5">
          <legend className="text-xs font-medium text-slate-700">Notify On</legend>
          <div className="flex flex-wrap gap-3 text-xs text-slate-700">
            {Object.entries(EVENT_TYPE_LABELS).map(([type, label]) => (
              <label key={type} className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={form.eventTypes.includes(type)}
                  onChange={() => toggleArrayValue("eventTypes", type)}
                  className="rounded border-slate-300"
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="space-y-1.5">
          <legend className="text-xs font-medium text-slate-700">Incident Sources</legend>
          <div className="flex flex-wrap gap-3 text-xs text-slate-700">
            {[
              { id: "alert_rule", label: "Alert Rules" },
              { id: "uptime_monitor", label: "Uptime Monitoring" }
            ].map((src) => (
              <label key={src.id} className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={form.sourceTypes.includes(src.id)}
                  onChange={() => toggleArrayValue("sourceTypes", src.id)}
                  className="rounded border-slate-300"
                />
                {src.label}
              </label>
            ))}
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
