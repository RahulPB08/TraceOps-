const UPTIME_STATUS_STYLES = {
  up: {
    label: "Up",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dotClass: "bg-emerald-500"
  },
  down: {
    label: "Down",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
    dotClass: "bg-rose-500"
  },
  degraded: {
    label: "Degraded",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    dotClass: "bg-amber-500"
  },
  pending: {
    label: "Pending",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
    dotClass: "bg-sky-500"
  },
  paused: {
    label: "Paused",
    badgeClass: "bg-slate-100 text-slate-600 border-slate-300",
    dotClass: "bg-slate-400"
  },
  unknown: {
    label: "Unknown",
    badgeClass: "bg-slate-50 text-slate-500 border-slate-200",
    dotClass: "bg-slate-300"
  }
};

export function getUptimeStatusStyle(status) {
  return UPTIME_STATUS_STYLES[status] || UPTIME_STATUS_STYLES.unknown;
}

export function formatAvailabilityPercent(value) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }
  return `${value.toFixed(value % 1 === 0 ? 0 : 2)}%`;
}

export function getCheckBarInfo(check) {
  if (!check.eligibleForAvailability) {
    return { colorClass: "bg-amber-400", label: `Monitoring error (${check.outcome})` };
  }
  if (check.success) {
    return {
      colorClass: "bg-emerald-500",
      label: `Success HTTP ${check.statusCode ?? ""} (${check.responseTimeMs}ms)`
    };
  }
  return {
    colorClass: "bg-rose-500",
    label: `Failed (${check.outcome}${check.statusCode ? ` ${check.statusCode}` : ""})`
  };
}
