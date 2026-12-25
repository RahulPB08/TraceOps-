export const UPTIME_METHODS = Object.freeze(["GET", "HEAD"]);

export const UPTIME_STATUSES = Object.freeze([
  "pending",
  "up",
  "down",
  "degraded",
  "paused",
  "unknown"
]);

export const UPTIME_OUTCOMES = Object.freeze([
  "success",
  "unexpected_status",
  "timeout",
  "dns_error",
  "connection_error",
  "tls_error",
  "network_error",
  "blocked_destination",
  "internal_error",
  "cancelled"
]);

export const UPTIME_DEFAULTS = Object.freeze({
  METHOD: "GET",
  EXPECTED_STATUS_CODES: [200],
  INTERVAL_SECONDS: 60,
  TIMEOUT_MS: 5000,
  FAILURE_THRESHOLD: 3,
  RECOVERY_THRESHOLD: 2,
  RESPONSE_TIME_THRESHOLD_MS: 1000
});

export const UPTIME_LIMITS = Object.freeze({
  MAX_URL_LENGTH: 2048,
  MAX_MONITORS_PER_PROJECT: 50,
  MAX_GLOBAL_ACTIVE_MONITORS: 500,
  MIN_INTERVAL_SECONDS: 30,
  MAX_INTERVAL_SECONDS: 3600,
  MIN_TIMEOUT_MS: 500,
  MAX_TIMEOUT_MS: 30000,
  MAX_EXPECTED_STATUS_CODES: 10,
  MIN_THRESHOLD_COUNT: 1,
  MAX_THRESHOLD_COUNT: 20,
  MAX_RESPONSE_TIME_THRESHOLD_MS: 30000,
  MAX_RESPONSE_BODY_BYTES: 64 * 1024,
  MAX_ERROR_MESSAGE_LENGTH: 240,
  SCHEDULER_TICK_MS: 10000,
  SCHEDULER_GLOBAL_CONCURRENCY: 6,
  SCHEDULER_PER_PROJECT_CONCURRENCY: 2,
  SCHEDULER_BATCH_SIZE: 25,
  DEFAULT_CHECK_RETENTION_DAYS: 14,
  STALE_MULTIPLIER: 3,
  STALE_GRACE_MS: 30000,
  MAX_ANALYTICS_SAMPLE: 10000,
  DEFAULT_PAGE_LIMIT: 20,
  MAX_PAGE_LIMIT: 100
});

export const SYNTHETIC_PROBE_HEADER = "x-traceops-uptime-probe";
export const PROBE_USER_AGENT = "TraceOps-Uptime-Monitor/1.0";
