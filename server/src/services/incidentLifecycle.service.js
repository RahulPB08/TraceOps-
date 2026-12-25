import { Incident } from "../models/Incident.js";
import { AppError } from "../utils/AppError.js";
import { ALERT_LIMITS } from "../config/alertDefaults.js";
import { isWorseValue, formatOperatorSymbol, getMetricUnit } from "../utils/thresholdEvaluation.js";
import { emitIncidentNotificationEvent } from "./notificationEvent.service.js";

function appendTimelineEntry(incident, entry) {
  incident.timeline.push({
    type: entry.type,
    timestamp: entry.timestamp || new Date(),
    actorId: entry.actorId || null,
    metricValue: entry.metricValue ?? null,
    message: entry.message
  });

  if (incident.timeline.length > ALERT_LIMITS.MAX_TIMELINE_EVENTS) {
    incident.timeline = incident.timeline.slice(-ALERT_LIMITS.MAX_TIMELINE_EVENTS);
  }
}

function mergeTraceIds(existing = [], incoming = []) {
  const merged = Array.from(new Set([...incoming, ...existing]));
  return merged.slice(0, ALERT_LIMITS.MAX_RELATED_TRACES);
}

function buildRuleSnapshot(rule) {
  return {
    name: rule.name,
    description: rule.description || "",
    scope: rule.scope,
    serviceName: rule.serviceName || null,
    method: rule.method || null,
    route: rule.route || null,
    metric: rule.metric,
    operator: rule.operator,
    threshold: rule.threshold,
    recoveryThreshold: rule.recoveryThreshold,
    windowSeconds: rule.windowSeconds,
    evaluationIntervalSeconds: rule.evaluationIntervalSeconds,
    minimumSamples: rule.minimumSamples,
    consecutiveBreaches: rule.consecutiveBreaches,
    consecutiveRecoveries: rule.consecutiveRecoveries,
    severity: rule.severity,
    configurationVersion: rule.configurationVersion
  };
}

function buildIncidentTitle(rule) {
  if (rule.scope === "endpoint" && rule.method && rule.route) {
    return `${rule.name} (${rule.method} ${rule.route})`;
  }
  if (rule.scope === "service" && rule.serviceName) {
    return `${rule.name} (${rule.serviceName})`;
  }
  return rule.name;
}

export async function findActiveIncident(projectId, ruleId) {
  return Incident.findOne({ projectId, ruleId, active: true });
}

export async function openOrUpdateIncident(rule, evaluation, now = new Date()) {
  const existing = await findActiveIncident(rule.projectId, rule._id);
  if (existing) {
    existing.currentValue = evaluation.value;
    if (isWorseValue(evaluation.value, existing.peakValue, rule.operator)) {
      existing.peakValue = evaluation.value;
    }
    existing.sampleCount = evaluation.sampleCount;
    existing.breachCount = evaluation.breachCount;
    existing.lastEvaluatedAt = now;
    existing.relatedTraceIds = mergeTraceIds(existing.relatedTraceIds, evaluation.relatedTraceIds);
    await existing.save();
    return { incident: existing, created: false };
  }

  const unit = getMetricUnit(rule.metric);
  const symbol = formatOperatorSymbol(rule.operator);

  try {
    const created = await Incident.create({
      projectId: rule.projectId,
      ruleId: rule._id,
      title: buildIncidentTitle(rule),
      description: rule.description || "",
      scope: rule.scope,
      serviceName: rule.serviceName || null,
      method: rule.method || null,
      route: rule.route || null,
      metric: rule.metric,
      operator: rule.operator,
      threshold: rule.threshold,
      recoveryThreshold: rule.recoveryThreshold,
      ruleConfigurationSnapshot: buildRuleSnapshot(rule),
      severity: rule.severity,
      status: "open",
      active: true,
      triggerValue: evaluation.value,
      currentValue: evaluation.value,
      peakValue: evaluation.value,
      sampleCount: evaluation.sampleCount,
      breachCount: evaluation.breachCount,
      startedAt: evaluation.from || now,
      detectedAt: now,
      lastEvaluatedAt: now,
      relatedTraceIds: evaluation.relatedTraceIds.slice(0, ALERT_LIMITS.MAX_RELATED_TRACES),
      timeline: [
        {
          type: "detected",
          timestamp: now,
          actorId: null,
          metricValue: evaluation.value,
          message: `Detected ${rule.metric} = ${evaluation.value}${unit} (${symbol} ${rule.threshold}${unit}) after ${evaluation.breachCount} consecutive evaluations`
        }
      ]
    });

    await emitIncidentNotificationEvent(created, "incident.created", now);
    return { incident: created, created: true };
  } catch (err) {
    // Handle concurrent creation race safely via the partial unique index.
    if (err?.code === 11000) {
      const winner = await findActiveIncident(rule.projectId, rule._id);
      if (winner) {
        winner.currentValue = evaluation.value;
        if (isWorseValue(evaluation.value, winner.peakValue, rule.operator)) {
          winner.peakValue = evaluation.value;
        }
        winner.sampleCount = evaluation.sampleCount;
        winner.lastEvaluatedAt = now;
        winner.relatedTraceIds = mergeTraceIds(winner.relatedTraceIds, evaluation.relatedTraceIds);
        await winner.save();
        return { incident: winner, created: false };
      }
    }
    throw err;
  }
}

export async function recordIncidentRecoveryProgress(
  incident,
  { value, sampleCount, relatedTraceIds, startedRecovery, now }
) {
  incident.currentValue = value;
  incident.sampleCount = sampleCount;
  incident.lastEvaluatedAt = now;
  incident.relatedTraceIds = mergeTraceIds(incident.relatedTraceIds, relatedTraceIds);

  if (startedRecovery) {
    appendTimelineEntry(incident, {
      type: "recovery_started",
      timestamp: now,
      metricValue: value,
      message: `Metric moved past recovery threshold (${value})`
    });
  }

  await incident.save();
  return incident;
}

export async function recordIncidentRecoveryInterrupted(
  incident,
  { value, sampleCount, relatedTraceIds, operator, now }
) {
  incident.currentValue = value;
  if (isWorseValue(value, incident.peakValue, operator)) {
    incident.peakValue = value;
  }
  incident.sampleCount = sampleCount;
  incident.lastEvaluatedAt = now;
  incident.relatedTraceIds = mergeTraceIds(incident.relatedTraceIds, relatedTraceIds);

  appendTimelineEntry(incident, {
    type: "recovery_interrupted",
    timestamp: now,
    metricValue: value,
    message: `Recovery interrupted (observed ${value})`
  });

  await incident.save();
  return incident;
}

export async function resolveIncidentAutomatically(incident, { value, sampleCount, now }) {
  incident.currentValue = value;
  incident.sampleCount = sampleCount;
  incident.status = "resolved";
  incident.active = false;
  incident.resolvedAt = now;
  incident.lastEvaluatedAt = now;
  incident.resolutionType = "automatic";
  incident.resolutionReason = "Monitored metric satisfied recovery conditions";
  incident.durationMs = Math.max(0, now.getTime() - new Date(incident.detectedAt).getTime());

  appendTimelineEntry(incident, {
    type: "auto_resolved",
    timestamp: now,
    metricValue: value,
    message: `Automatically resolved after recovery conditions were satisfied (latest value: ${value})`
  });

  await incident.save();
  await emitIncidentNotificationEvent(incident, "incident.resolved", now);
  return incident;
}

export async function acknowledgeIncident(projectId, incidentId, actorId, now = new Date()) {
  const incident = await Incident.findOne({ _id: incidentId, projectId });
  if (!incident) {
    throw new AppError(404, "INCIDENT_NOT_FOUND", "Incident not found");
  }

  if (incident.status === "resolved") {
    throw new AppError(409, "INVALID_TRANSITION", "Cannot acknowledge a resolved incident");
  }

  // Repeated acknowledgement is idempotent.
  if (incident.status === "acknowledged") {
    return incident;
  }

  incident.status = "acknowledged";
  incident.acknowledgedAt = now;
  incident.acknowledgedBy = actorId;
  appendTimelineEntry(incident, {
    type: "acknowledged",
    timestamp: now,
    actorId,
    metricValue: incident.currentValue,
    message: "Incident acknowledged"
  });

  await incident.save();
  await emitIncidentNotificationEvent(incident, "incident.acknowledged", now);
  return incident;
}

export async function resolveIncidentManually(
  projectId,
  incidentId,
  actorId,
  reason = "Manually resolved by operator",
  now = new Date()
) {
  const incident = await Incident.findOne({ _id: incidentId, projectId });
  if (!incident) {
    throw new AppError(404, "INCIDENT_NOT_FOUND", "Incident not found");
  }

  // Repeated resolution is idempotent.
  if (incident.status === "resolved") {
    return incident;
  }

  incident.status = "resolved";
  incident.active = false;
  incident.resolvedAt = now;
  incident.resolvedBy = actorId;
  incident.resolutionType = "manual";
  incident.resolutionReason = reason || "Manually resolved by operator";
  incident.durationMs = Math.max(0, now.getTime() - new Date(incident.detectedAt).getTime());

  appendTimelineEntry(incident, {
    type: "manual_resolved",
    timestamp: now,
    actorId,
    metricValue: incident.currentValue,
    message: incident.resolutionReason
  });

  await incident.save();
  await emitIncidentNotificationEvent(incident, "incident.resolved", now);
  return incident;
}

export async function closeActiveIncidentForRuleChange(
  projectId,
  ruleId,
  { timelineType, reason, actorId = null, now = new Date() }
) {
  const incident = await findActiveIncident(projectId, ruleId);
  if (!incident) {
    return null;
  }

  incident.status = "resolved";
  incident.active = false;
  incident.resolvedAt = now;
  incident.resolvedBy = actorId;
  incident.resolutionType = "config_change";
  incident.resolutionReason = reason;
  incident.durationMs = Math.max(0, now.getTime() - new Date(incident.detectedAt).getTime());

  appendTimelineEntry(incident, {
    type: timelineType,
    timestamp: now,
    actorId,
    metricValue: incident.currentValue,
    message: reason
  });

  await incident.save();
  await emitIncidentNotificationEvent(incident, "incident.resolved", now);
  return incident;
}
