export const NOTIFICATION_PROVIDERS = Object.freeze(["slack", "discord", "custom_webhook"]);

export const NOTIFICATION_EVENT_TYPES = Object.freeze([
  "incident.created",
  "incident.acknowledged",
  "incident.resolved"
]);

export const NOTIFICATION_SEVERITIES = Object.freeze(["warning", "critical"]);

export const SEVERITY_RANK = Object.freeze({
  warning: 1,
  critical: 2
});

export const NOTIFICATION_SOURCE_TYPES = Object.freeze(["alert_rule", "uptime_monitor"]);

export const DELIVERY_STATUSES = Object.freeze([
  "pending",
  "processing",
  "retry_scheduled",
  "delivered",
  "failed",
  "cancelled"
]);

export const NOTIFICATION_LIMITS = Object.freeze({
  MAX_INTEGRATIONS_PER_PROJECT: 20,
  MAX_URL_LENGTH: 2048,
  MAX_PAYLOAD_BYTES: 32 * 1024,
  MAX_RESPONSE_BODY_BYTES: 16 * 1024,
  MAX_ERROR_MESSAGE_LENGTH: 240,
  MAX_ATTEMPTS: 5,
  MAX_MANUAL_RETRIES: 3,
  MAX_ATTEMPT_HISTORY: 10,
  REQUEST_TIMEOUT_MS: 5000,
  RETRY_DELAYS_MS: Object.freeze([30000, 120000, 480000, 1800000]),
  MAX_RETRY_DELAY_MS: 1800000,
  LEASE_DURATION_MS: 60000,
  WORKER_TICK_MS: 5000,
  WORKER_BATCH_SIZE: 20,
  WORKER_GLOBAL_CONCURRENCY: 4,
  WORKER_PER_PROJECT_CONCURRENCY: 2,
  MAX_PENDING_DELIVERIES_PER_PROJECT: 500,
  DEFAULT_PAGE_LIMIT: 20,
  MAX_PAGE_LIMIT: 100
});
