export const REALTIME_EVENT_TYPES = Object.freeze({
  STREAM_CONNECTED: "stream.connected",
  STREAM_HEARTBEAT: "stream.heartbeat",
  STREAM_RESYNC_REQUIRED: "stream.resync_required",

  TELEMETRY_BATCH_INGESTED: "telemetry.batch_ingested",
  METRICS_INVALIDATED: "metrics.invalidated",
  DEPENDENCIES_INVALIDATED: "dependencies.invalidated",
  TRACES_UPDATED: "traces.updated",

  INCIDENT_CREATED: "incident.created",
  INCIDENT_ACKNOWLEDGED: "incident.acknowledged",
  INCIDENT_RESOLVED: "incident.resolved",

  SDK_HEALTH_UPDATED: "sdk.health_updated",

  UPTIME_CHECK_COMPLETED: "uptime.check_completed",
  UPTIME_STATUS_CHANGED: "uptime.status_changed",

  NOTIFICATION_DELIVERY_UPDATED: "notification.delivery_updated"
});

export const VALID_EVENT_TYPE_SET = new Set(Object.values(REALTIME_EVENT_TYPES));
