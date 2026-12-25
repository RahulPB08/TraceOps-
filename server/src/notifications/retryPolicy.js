import { NOTIFICATION_LIMITS } from "../config/notificationDefaults.js";

const PERMANENT_HTTP_STATUSES = new Set([400, 401, 403, 404, 405, 410, 413, 415, 422]);

export function parseRetryAfterMs(headerValue, nowMs = Date.now()) {
  if (!headerValue) return null;
  const trimmed = String(headerValue).trim();

  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Math.min(NOTIFICATION_LIMITS.MAX_RETRY_DELAY_MS, Math.max(0, seconds * 1000));
  }

  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate)) {
    return Math.min(NOTIFICATION_LIMITS.MAX_RETRY_DELAY_MS, Math.max(0, parsedDate - nowMs));
  }

  return null;
}

export function classifyDeliveryOutcome({ outcome, httpStatus }) {
  if (outcome === "success") {
    return { status: "delivered", retryable: false };
  }

  if (outcome === "blocked_destination" || outcome === "invalid_config") {
    return { status: "failed", retryable: false };
  }

  if (httpStatus && PERMANENT_HTTP_STATUSES.has(httpStatus)) {
    return { status: "failed", retryable: false };
  }

  if (
    outcome === "timeout" ||
    outcome === "connection_error" ||
    outcome === "dns_error" ||
    outcome === "network_error" ||
    httpStatus === 408 ||
    httpStatus === 429 ||
    (httpStatus && httpStatus >= 500)
  ) {
    return { status: "retry_scheduled", retryable: true };
  }

  return { status: "failed", retryable: false };
}

export function computeNextRetryDelayMs(
  attemptCount,
  { retryAfterHeader = null, nowMs = Date.now(), randomFn = Math.random } = {}
) {
  const retryAfterMs = parseRetryAfterMs(retryAfterHeader, nowMs);
  if (retryAfterMs !== null) {
    return Math.max(1000, retryAfterMs);
  }

  const schedule = NOTIFICATION_LIMITS.RETRY_DELAYS_MS;
  const idx = Math.min(Math.max(0, attemptCount - 1), schedule.length - 1);
  const base = schedule[idx];
  // Add up to 20% positive jitter to avoid synchronized retry storms.
  const jitter = Math.floor(base * 0.2 * randomFn());
  return Math.min(NOTIFICATION_LIMITS.MAX_RETRY_DELAY_MS, base + jitter);
}
