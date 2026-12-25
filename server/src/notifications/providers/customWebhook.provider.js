export function formatCustomWebhookPayload({
  eventId,
  eventType,
  occurredAt,
  projectId,
  projectName,
  incident,
  incidentUrl
}) {
  return {
    schemaVersion: "1.0",
    eventId,
    eventType,
    occurredAt: new Date(occurredAt).toISOString(),
    project: {
      id: projectId,
      name: projectName || "TraceOps"
    },
    incident: {
      id: incident.id,
      title: incident.title,
      sourceType: incident.sourceType || "alert_rule",
      sourceId: incident.sourceId || null,
      serviceName: incident.serviceName || null,
      severity: incident.severity,
      status: incident.status,
      metric: incident.metric,
      currentValue: incident.currentValue,
      threshold: incident.threshold,
      resolutionType: incident.resolutionType || null,
      detectedAt: incident.detectedAt ? new Date(incident.detectedAt).toISOString() : null,
      resolvedAt: incident.resolvedAt ? new Date(incident.resolvedAt).toISOString() : null
    },
    links: {
      incident: incidentUrl || null
    }
  };
}

export function formatCustomWebhookTestPayload({ projectId, projectName }) {
  return {
    schemaVersion: "1.0",
    eventId: `test-${Date.now()}`,
    eventType: "integration.test",
    occurredAt: new Date().toISOString(),
    project: {
      id: projectId,
      name: projectName || "TraceOps"
    },
    test: true,
    message: "Your TraceOps custom webhook integration is configured correctly."
  };
}
