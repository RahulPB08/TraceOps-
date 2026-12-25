import { Incident } from "../models/Incident.js";
import { ALERT_LIMITS } from "../config/alertDefaults.js";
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

function buildMonitorSnapshot(monitor) {
  return {
    name: monitor.name,
    description: monitor.description || "",
    url: monitor.url,
    method: monitor.method,
    expectedStatusCodes: monitor.expectedStatusCodes,
    intervalSeconds: monitor.intervalSeconds,
    timeoutMs: monitor.timeoutMs,
    failureThreshold: monitor.failureThreshold,
    recoveryThreshold: monitor.recoveryThreshold,
    responseTimeThresholdMs: monitor.responseTimeThresholdMs,
    serviceName: monitor.serviceName || null,
    configurationVersion: monitor.configurationVersion
  };
}

export async function findActiveMonitorIncident(projectId, monitorId) {
  return Incident.findOne({ projectId, monitorId, active: true });
}

export async function openOrUpdateMonitorIncident(
  monitor,
  probeResult,
  firstFailureAt,
  consecutiveFailures,
  now = new Date()
) {
  const existing = await findActiveMonitorIncident(monitor.projectId, monitor._id);
  if (existing) {
    existing.currentValue = 0;
    existing.sampleCount += 1;
    existing.breachCount = consecutiveFailures;
    existing.lastEvaluatedAt = now;
    await existing.save();
    return { incident: existing, created: false };
  }

  const reason = probeResult.errorMessage || `Endpoint check failed (${probeResult.outcome})`;

  try {
    const created = await Incident.create({
      projectId: monitor.projectId,
      sourceType: "uptime_monitor",
      sourceId: monitor._id,
      ruleId: null,
      monitorId: monitor._id,
      title: `${monitor.name} is down`,
      description: reason,
      scope: "endpoint",
      serviceName: monitor.serviceName || null,
      method: monitor.method,
      route: monitor.url,
      metric: "uptime_availability",
      operator: "lt",
      threshold: 100,
      recoveryThreshold: 100,
      ruleConfigurationSnapshot: buildMonitorSnapshot(monitor),
      severity: "critical",
      status: "open",
      active: true,
      triggerValue: 0,
      currentValue: 0,
      peakValue: 0,
      sampleCount: consecutiveFailures,
      breachCount: consecutiveFailures,
      startedAt: firstFailureAt || probeResult.startedAt || now,
      detectedAt: now,
      lastEvaluatedAt: now,
      relatedTraceIds: [],
      timeline: [
        {
          type: "detected",
          timestamp: now,
          actorId: null,
          metricValue: 0,
          message: `Confirmed downtime after ${consecutiveFailures} consecutive failures: ${reason}`
        }
      ]
    });
    await emitIncidentNotificationEvent(created, "incident.created", now);
    return { incident: created, created: true };
  } catch (err) {
    if (err?.code === 11000) {
      const winner = await findActiveMonitorIncident(monitor.projectId, monitor._id);
      if (winner) {
        winner.breachCount = consecutiveFailures;
        winner.lastEvaluatedAt = now;
        await winner.save();
        return { incident: winner, created: false };
      }
    }
    throw err;
  }
}

export async function resolveMonitorIncidentAutomatically(
  projectId,
  monitorId,
  probeResult,
  now = new Date()
) {
  const incident = await findActiveMonitorIncident(projectId, monitorId);
  if (!incident) {
    return null;
  }

  incident.currentValue = 100;
  incident.status = "resolved";
  incident.active = false;
  incident.resolvedAt = now;
  incident.lastEvaluatedAt = now;
  incident.resolutionType = "automatic";
  incident.resolutionReason = "Monitored endpoint recovered after consecutive successful checks";
  incident.durationMs = Math.max(0, now.getTime() - new Date(incident.detectedAt).getTime());

  appendTimelineEntry(incident, {
    type: "auto_resolved",
    timestamp: now,
    metricValue: 100,
    message: `Automatically resolved after endpoint returned HTTP ${probeResult.statusCode ?? "OK"} (${probeResult.responseTimeMs}ms)`
  });

  await incident.save();
  await emitIncidentNotificationEvent(incident, "incident.resolved", now);
  return incident;
}

export async function closeActiveIncidentForMonitorChange(
  projectId,
  monitorId,
  { timelineType, reason, actorId = null, now = new Date() }
) {
  const incident = await findActiveMonitorIncident(projectId, monitorId);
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
