export const ALERT_METRICS = [
  "server_error_rate",
  "avg_latency",
  "p95_latency",
  "server_error_count",
  "request_count",
  "uptime_availability"
];

export const ALERT_OPERATORS = ["gt", "gte", "lt", "lte"];
export const ALERT_SCOPES = ["project", "service", "endpoint"];
export const ALERT_SEVERITIES = ["warning", "critical"];
export const VALID_HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

export const ALERT_LIMITS = {
  MAX_RULES_PER_PROJECT: 50,
  MIN_WINDOW_SECONDS: 60,
  MAX_WINDOW_SECONDS: 24 * 60 * 60,
  MIN_EVALUATION_INTERVAL_SECONDS: 15,
  MAX_EVALUATION_INTERVAL_SECONDS: 3600,
  MAX_CONSECUTIVE_COUNT: 20,
  MAX_MINIMUM_SAMPLES: 100000,
  MAX_METRIC_SAMPLE: 10000,
  MAX_TIMELINE_EVENTS: 50,
  MAX_RELATED_TRACES: 20,
  SCHEDULER_TICK_MS: 10000,
  SCHEDULER_CONCURRENCY: 4,
  SCHEDULER_BATCH_SIZE: 25
};
