const SDK_STATUS_STYLES = {
  healthy: {
    label: "Healthy",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dotClass: "bg-emerald-500"
  },
  degraded: {
    label: "Degraded",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    dotClass: "bg-amber-500"
  },
  critical: {
    label: "Critical",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
    dotClass: "bg-rose-500"
  },
  stale: {
    label: "Stale",
    badgeClass: "bg-orange-50 text-orange-800 border-orange-200",
    dotClass: "bg-orange-500"
  },
  stopped: {
    label: "Stopped",
    badgeClass: "bg-slate-100 text-slate-600 border-slate-300",
    dotClass: "bg-slate-400"
  },
  unknown: {
    label: "Unknown",
    badgeClass: "bg-slate-50 text-slate-500 border-slate-200",
    dotClass: "bg-slate-300"
  }
};

export function getSdkStatusStyle(status) {
  return SDK_STATUS_STYLES[status] || SDK_STATUS_STYLES.unknown;
}

export function formatPercentOrDash(value) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }
  return `${value.toFixed(value % 1 === 0 ? 0 : 1)}%`;
}

export const DROP_REASON_LABELS = {
  queueOverflow: "Queue Overflow",
  retryExhausted: "Retry Exhausted",
  permanentRejection: "Permanent Rejection (4xx)",
  shutdownTimeout: "Shutdown Timeout"
};
