import { Incident } from "../models/Incident.js";
import { AppError } from "../utils/AppError.js";
import { getTimeRangeBounds, roundMetric, escapeRegex } from "../utils/metrics.js";
import { buildMetricHistory } from "./metricEvaluation.service.js";

function serializeIncident(incident) {
  const nowMs = Date.now();
  const durationMs =
    incident.status === "resolved" && typeof incident.durationMs === "number"
      ? incident.durationMs
      : Math.max(0, nowMs - new Date(incident.detectedAt).getTime());

  return {
    id: incident._id.toString(),
    projectId: incident.projectId.toString(),
    sourceType: incident.sourceType || "alert_rule",
    sourceId: incident.sourceId
      ? incident.sourceId.toString()
      : incident.ruleId?.toString() || null,
    ruleId: incident.ruleId ? incident.ruleId.toString() : null,
    monitorId: incident.monitorId ? incident.monitorId.toString() : null,
    title: incident.title,
    description: incident.description,
    scope: incident.scope,
    serviceName: incident.serviceName,
    method: incident.method,
    route: incident.route,
    metric: incident.metric,
    operator: incident.operator,
    threshold: incident.threshold,
    recoveryThreshold: incident.recoveryThreshold,
    ruleConfigurationSnapshot: incident.ruleConfigurationSnapshot,
    severity: incident.severity,
    status: incident.status,
    active: incident.active,
    triggerValue: incident.triggerValue,
    currentValue: incident.currentValue,
    peakValue: incident.peakValue,
    sampleCount: incident.sampleCount,
    breachCount: incident.breachCount,
    startedAt: incident.startedAt,
    detectedAt: incident.detectedAt,
    lastEvaluatedAt: incident.lastEvaluatedAt,
    acknowledgedAt: incident.acknowledgedAt,
    acknowledgedBy: incident.acknowledgedBy ? incident.acknowledgedBy.toString() : null,
    resolvedAt: incident.resolvedAt,
    resolvedBy: incident.resolvedBy ? incident.resolvedBy.toString() : null,
    resolutionType: incident.resolutionType,
    resolutionReason: incident.resolutionReason,
    durationMs,
    relatedTraceIds: incident.relatedTraceIds || [],
    timeline: incident.timeline || [],
    createdAt: incident.createdAt,
    updatedAt: incident.updatedAt
  };
}

export async function listIncidents(projectId, filters) {
  const bounds = getTimeRangeBounds(filters.range);
  const match = {
    projectId,
    detectedAt: { $gte: bounds.from, $lte: bounds.to }
  };

  if (filters.status) match.status = filters.status;
  if (filters.severity) match.severity = filters.severity;
  if (filters.service) match.serviceName = filters.service;
  if (filters.metric) match.metric = filters.metric;
  if (filters.search) {
    match.title = { $regex: escapeRegex(filters.search), $options: "i" };
  }

  const direction = filters.order === "asc" ? 1 : -1;
  const sortObj = { [filters.sortBy]: direction, _id: direction };
  const skip = (filters.page - 1) * filters.limit;

  const [items, totalItems] = await Promise.all([
    Incident.find(match).sort(sortObj).skip(skip).limit(filters.limit).lean(),
    Incident.countDocuments(match)
  ]);

  return {
    range: bounds.range,
    from: bounds.from.toISOString(),
    to: bounds.to.toISOString(),
    items: items.map(serializeIncident),
    pagination: {
      page: filters.page,
      limit: filters.limit,
      totalItems,
      totalPages: Math.ceil(totalItems / filters.limit)
    }
  };
}

export async function getIncidentOverview(projectId, range = "7d") {
  const bounds = getTimeRangeBounds(range);
  const windowMatch = {
    projectId,
    detectedAt: { $gte: bounds.from, $lte: bounds.to }
  };

  const [activeRows, windowRows, resolvedAvg, services] = await Promise.all([
    Incident.aggregate([
      { $match: { projectId, active: true } },
      {
        $group: {
          _id: null,
          open: { $sum: { $cond: [{ $eq: ["$status", "open"] }, 1, 0] } },
          acknowledged: { $sum: { $cond: [{ $eq: ["$status", "acknowledged"] }, 1, 0] } },
          activeCritical: { $sum: { $cond: [{ $eq: ["$severity", "critical"] }, 1, 0] } }
        }
      }
    ]),
    Incident.aggregate([
      { $match: windowMatch },
      {
        $group: {
          _id: null,
          resolved: { $sum: { $cond: [{ $eq: ["$status", "resolved"] }, 1, 0] } },
          warningCount: { $sum: { $cond: [{ $eq: ["$severity", "warning"] }, 1, 0] } },
          criticalCount: { $sum: { $cond: [{ $eq: ["$severity", "critical"] }, 1, 0] } }
        }
      }
    ]),
    Incident.aggregate([
      { $match: { ...windowMatch, status: "resolved", durationMs: { $ne: null } } },
      { $group: { _id: null, avgResolutionMs: { $avg: "$durationMs" } } }
    ]),
    Incident.distinct("serviceName", { projectId, serviceName: { $ne: null } })
  ]);

  const active = activeRows[0] || { open: 0, acknowledged: 0, activeCritical: 0 };
  const inWindow = windowRows[0] || { resolved: 0, warningCount: 0, criticalCount: 0 };

  return {
    range: bounds.range,
    from: bounds.from.toISOString(),
    to: bounds.to.toISOString(),
    openIncidents: active.open,
    acknowledgedIncidents: active.acknowledged,
    resolvedIncidents: inWindow.resolved,
    activeCriticalIncidents: active.activeCritical,
    avgResolutionMs: roundMetric(resolvedAvg[0]?.avgResolutionMs || 0),
    bySeverity: {
      warning: inWindow.warningCount,
      critical: inWindow.criticalCount
    },
    services: services.sort()
  };
}

export async function getIncidentById(projectId, incidentId) {
  const incident = await Incident.findOne({ _id: incidentId, projectId }).lean();
  if (!incident) {
    throw new AppError(404, "INCIDENT_NOT_FOUND", "Incident not found");
  }

  const startMs = new Date(incident.startedAt).getTime() - 10 * 60 * 1000;
  const endMs = incident.resolvedAt
    ? new Date(incident.resolvedAt).getTime() + 10 * 60 * 1000
    : Date.now();

  if (incident.sourceType === "uptime_monitor") {
    return {
      incident: serializeIncident(incident),
      metricHistory: [],
      metricHistorySource: "Active uptime probes (view monitor details for response time chart)"
    };
  }

  const metricHistory = await buildMetricHistory(incident, {
    from: new Date(startMs),
    to: new Date(endMs),
    bucketCount: 24
  });

  return {
    incident: serializeIncident(incident),
    metricHistory,
    metricHistorySource: "Reconstructed from retained RequestEvent records"
  };
}

export async function getActiveIncidentCountsByService(projectId) {
  const rows = await Incident.aggregate([
    { $match: { projectId, active: true, serviceName: { $ne: null } } },
    {
      $group: {
        _id: "$serviceName",
        activeIncidentCount: { $sum: 1 },
        criticalIncidentCount: { $sum: { $cond: [{ $eq: ["$severity", "critical"] }, 1, 0] } }
      }
    }
  ]);

  return new Map(rows.map((row) => [row._id, row]));
}

export { serializeIncident };
