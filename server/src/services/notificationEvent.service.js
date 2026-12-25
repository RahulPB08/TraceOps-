import { NotificationEvent } from "../models/NotificationEvent.js";
import { logger } from "../config/logger.js";
import { monitoringEvents } from "../realtime/eventDispatcher.js";

export function buildIncidentEventId(incidentId, eventType) {
  return `inc:${incidentId}:${eventType}`;
}

export function buildIncidentSnapshot(incident) {
  return {
    id: incident._id.toString(),
    projectId: incident.projectId.toString(),
    title: incident.title,
    sourceType: incident.sourceType || "alert_rule",
    sourceId:
      incident.sourceId?.toString?.() ||
      incident.ruleId?.toString?.() ||
      incident.monitorId?.toString?.() ||
      null,
    serviceName: incident.serviceName || null,
    severity: incident.severity,
    status: incident.status,
    metric: incident.metric,
    currentValue: incident.currentValue,
    threshold: incident.threshold,
    resolutionType: incident.resolutionType || null,
    detectedAt: incident.detectedAt ? new Date(incident.detectedAt).toISOString() : null,
    resolvedAt: incident.resolvedAt ? new Date(incident.resolvedAt).toISOString() : null
  };
}

/**
 * Persists a durable NotificationEvent outbox record.
 * Uses a deterministic eventId so retries never produce duplicate events.
 * Failures are logged and swallowed so notification outages never break incident transitions.
 */
export async function emitIncidentNotificationEvent(incident, eventType, occurredAt = new Date()) {
  if (!incident?._id || !incident?.projectId) {
    return null;
  }

  const eventId = buildIncidentEventId(incident._id.toString(), eventType);

  try {
    const snapshot = buildIncidentSnapshot(incident);
    const doc = await NotificationEvent.create({
      projectId: incident.projectId,
      eventId,
      eventType,
      schemaVersion: "1.0",
      incidentId: incident._id,
      incidentSnapshot: snapshot,
      occurredAt,
      routingStatus: "pending",
      routingAttempts: 0,
      nextRoutingAttemptAt: occurredAt
    });
    monitoringEvents.publish({
      type: eventType,
      projectId: incident.projectId,
      occurredAt: occurredAt.toISOString(),
      data: {
        incidentId: snapshot.id,
        title: snapshot.title,
        serviceName: snapshot.serviceName,
        severity: snapshot.severity,
        status: snapshot.status,
        sourceType: snapshot.sourceType,
        resolutionType: snapshot.resolutionType
      }
    });
    return doc;
  } catch (err) {
    if (err?.code === 11000) {
      return null;
    }
    logger.error(
      {
        incidentId: incident._id.toString(),
        eventType,
        errName: err?.name,
        errMessage: err?.message
      },
      "Failed to persist notification outbox event"
    );
    return null;
  }
}
