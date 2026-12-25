export const PROVIDER_LABELS = {
  slack: "Slack",
  discord: "Discord",
  custom_webhook: "Custom Webhook"
};

export const EVENT_TYPE_LABELS = {
  "incident.created": "Incident Created",
  "incident.acknowledged": "Incident Acknowledged",
  "incident.resolved": "Incident Resolved"
};

const DELIVERY_STATUS_STYLES = {
  delivered: {
    label: "Delivered",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200"
  },
  pending: { label: "Pending", badgeClass: "bg-sky-50 text-sky-700 border-sky-200" },
  processing: { label: "Processing", badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  retry_scheduled: {
    label: "Retry Scheduled",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200"
  },
  failed: { label: "Failed", badgeClass: "bg-rose-50 text-rose-700 border-rose-200" },
  cancelled: { label: "Cancelled", badgeClass: "bg-slate-100 text-slate-600 border-slate-300" }
};

const INTEGRATION_HEALTH_STYLES = {
  healthy: { label: "Healthy", badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  degraded: { label: "Degraded", badgeClass: "bg-amber-50 text-amber-800 border-amber-200" },
  failing: { label: "Failing", badgeClass: "bg-rose-50 text-rose-700 border-rose-200" },
  untested: { label: "Untested", badgeClass: "bg-slate-50 text-slate-600 border-slate-200" },
  disabled: { label: "Disabled", badgeClass: "bg-slate-100 text-slate-500 border-slate-300" }
};

export function getDeliveryStatusStyle(status) {
  return DELIVERY_STATUS_STYLES[status] || DELIVERY_STATUS_STYLES.pending;
}

export function getIntegrationHealthStyle(status) {
  return INTEGRATION_HEALTH_STYLES[status] || INTEGRATION_HEALTH_STYLES.untested;
}
