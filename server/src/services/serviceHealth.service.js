import { SERVICE_HEALTH_THRESHOLDS } from "../config/healthThresholds.js";

/**
 * Threshold-based informational service health classification.
 * Critical conditions take precedence over warning conditions.
 * Idle services are never classified as offline by passive monitoring.
 */
export function classifyServiceHealth(
  { requestCount = 0, errorRate = 0, p95LatencyMs = 0 } = {},
  thresholds = SERVICE_HEALTH_THRESHOLDS
) {
  if (!Number.isFinite(requestCount) || requestCount < thresholds.MIN_REQUEST_SAMPLE) {
    return "unknown";
  }

  const safeErrorRate = Number.isFinite(errorRate) ? errorRate : 0;
  const safeP95 = Number.isFinite(p95LatencyMs) ? p95LatencyMs : 0;

  if (
    safeErrorRate >= thresholds.ERROR_RATE_CRITICAL_PCT ||
    safeP95 >= thresholds.P95_CRITICAL_MS
  ) {
    return "critical";
  }

  if (safeErrorRate >= thresholds.ERROR_RATE_WARNING_PCT || safeP95 >= thresholds.P95_WARNING_MS) {
    return "warning";
  }

  return "healthy";
}
