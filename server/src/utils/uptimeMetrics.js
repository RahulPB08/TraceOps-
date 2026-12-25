import { UPTIME_LIMITS } from "../config/uptimeDefaults.js";

const NON_ELIGIBLE_OUTCOMES = new Set(["blocked_destination", "internal_error", "cancelled"]);

export function isEligibleForAvailability(outcome) {
  return !NON_ELIGIBLE_OUTCOMES.has(outcome);
}

export function roundAvailability(value) {
  return Math.round(value * 100) / 100;
}

export function calculateObservedAvailability(successfulChecks, totalEligibleChecks) {
  if (!totalEligibleChecks || totalEligibleChecks <= 0) {
    return null;
  }
  return roundAvailability(((successfulChecks || 0) / totalEligibleChecks) * 100);
}

export function calculateExpectedChecks(monitor, from, to) {
  if (!monitor || !monitor.enabled) return null;
  const intervalMs = (monitor.intervalSeconds || 60) * 1000;
  const createdAtMs = monitor.createdAt ? new Date(monitor.createdAt).getTime() : from.getTime();
  const effectiveStart = Math.max(from.getTime(), createdAtMs);
  const effectiveEnd = to.getTime();
  if (effectiveEnd <= effectiveStart || intervalMs <= 0) {
    return 0;
  }
  return Math.max(1, Math.floor((effectiveEnd - effectiveStart) / intervalMs));
}

export function calculateMonitoringCoverage(eligibleChecks, expectedChecks) {
  if (expectedChecks === null || expectedChecks === undefined || expectedChecks <= 0) {
    return null;
  }
  return roundAvailability(Math.min(100, ((eligibleChecks || 0) / expectedChecks) * 100));
}

export function getMonitorStaleThresholdMs(intervalSeconds = 60) {
  return (
    Math.max(intervalSeconds * 1000 * UPTIME_LIMITS.STALE_MULTIPLIER, 120000) +
    UPTIME_LIMITS.STALE_GRACE_MS
  );
}

export function getEffectiveDisplayStatus(monitor, now = new Date()) {
  if (!monitor.enabled) return "paused";
  if (!monitor.lastCheckAt) return "pending";

  const staleThresholdMs = getMonitorStaleThresholdMs(monitor.intervalSeconds);
  const ageMs = now.getTime() - new Date(monitor.lastCheckAt).getTime();
  if (ageMs > staleThresholdMs) {
    return "unknown";
  }

  return monitor.status || "pending";
}

export function floorToIntervalSlot(date, intervalSeconds) {
  const intervalMs = Math.max(1, intervalSeconds) * 1000;
  return new Date(Math.floor(date.getTime() / intervalMs) * intervalMs);
}
