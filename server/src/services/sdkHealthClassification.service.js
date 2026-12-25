import { SDK_HEALTH_THRESHOLDS } from "../config/sdkHealthDefaults.js";
import { calculateEventDropRate, calculateQueueUtilization } from "../utils/diagnosticMetrics.js";

const MIN_DROP_RATE_SAMPLE = 10;

export function getStaleThresholdMs(reportIntervalMs = 60000) {
  return (
    Math.max(
      reportIntervalMs * SDK_HEALTH_THRESHOLDS.STALE_INTERVAL_MULTIPLIER,
      SDK_HEALTH_THRESHOLDS.MIN_STALE_WINDOW_MS
    ) + SDK_HEALTH_THRESHOLDS.STALE_GRACE_MS
  );
}

/**
 * Classifies an SDK instance using critical-before-warning precedence.
 * Explicitly distinguishes graceful shutdown ("stopped") from missing reports ("stale").
 */
export function classifySdkHealthWithReasons(instance, now = new Date()) {
  if (!instance || !instance.lastSeenAt) {
    return {
      status: "unknown",
      reasons: ["No diagnostic reports received yet"],
      isStale: false,
      staleThresholdMs: getStaleThresholdMs(instance?.reportIntervalMs)
    };
  }

  const staleThresholdMs = getStaleThresholdMs(instance.reportIntervalMs);
  const ageMs = now.getTime() - new Date(instance.lastSeenAt).getTime();

  if (instance.shutdownReportedAt) {
    return {
      status: "stopped",
      reasons: ["Instance reported graceful shutdown"],
      isStale: false,
      staleThresholdMs
    };
  }

  if (ageMs > staleThresholdMs) {
    return {
      status: "stale",
      reasons: [`No diagnostic report received in ${Math.round(ageMs / 1000)}s`],
      isStale: true,
      staleThresholdMs
    };
  }

  const counters = instance.counters || {};
  const queue = instance.queue || {};
  const consecutiveFailures = counters.consecutiveFailures || 0;
  const queueUtilization = calculateQueueUtilization(counters.queuedEvents, queue.capacity);
  const dropRate = calculateEventDropRate(counters.eventsDropped, counters.eventsCollected);

  const criticalReasons = [];
  if (consecutiveFailures >= SDK_HEALTH_THRESHOLDS.CONSECUTIVE_FAILURE_CRITICAL) {
    criticalReasons.push(`${consecutiveFailures} consecutive batch failures`);
  }
  if (
    queueUtilization !== null &&
    queueUtilization >= SDK_HEALTH_THRESHOLDS.QUEUE_CRITICAL_PERCENT
  ) {
    criticalReasons.push(`Queue utilization at ${queueUtilization}%`);
  }
  if (
    dropRate !== null &&
    (counters.eventsCollected || 0) >= MIN_DROP_RATE_SAMPLE &&
    dropRate >= SDK_HEALTH_THRESHOLDS.DROP_RATE_CRITICAL_PERCENT
  ) {
    criticalReasons.push(`Event drop rate at ${dropRate}%`);
  }

  if (criticalReasons.length > 0) {
    return {
      status: "critical",
      reasons: criticalReasons,
      isStale: false,
      staleThresholdMs
    };
  }

  const degradedReasons = [];
  if (consecutiveFailures >= SDK_HEALTH_THRESHOLDS.CONSECUTIVE_FAILURE_WARNING) {
    degradedReasons.push(`${consecutiveFailures} consecutive batch failures`);
  }
  if (
    queueUtilization !== null &&
    queueUtilization >= SDK_HEALTH_THRESHOLDS.QUEUE_WARNING_PERCENT
  ) {
    degradedReasons.push(`Queue utilization at ${queueUtilization}%`);
  }
  if (
    dropRate !== null &&
    (counters.eventsCollected || 0) >= MIN_DROP_RATE_SAMPLE &&
    dropRate >= SDK_HEALTH_THRESHOLDS.DROP_RATE_WARNING_PERCENT
  ) {
    degradedReasons.push(`Event drop rate at ${dropRate}%`);
  }

  if (degradedReasons.length > 0) {
    return {
      status: "degraded",
      reasons: degradedReasons,
      isStale: false,
      staleThresholdMs
    };
  }

  return {
    status: "healthy",
    reasons: [],
    isStale: false,
    staleThresholdMs
  };
}

export function classifySdkHealth(instance, now = new Date()) {
  return classifySdkHealthWithReasons(instance, now).status;
}
