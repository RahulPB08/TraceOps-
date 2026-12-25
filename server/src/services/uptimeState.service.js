import { UptimeCheck } from "../models/UptimeCheck.js";
import { UptimeMonitor } from "../models/UptimeMonitor.js";
import { isEligibleForAvailability } from "../utils/uptimeMetrics.js";
import {
  openOrUpdateMonitorIncident,
  resolveMonitorIncidentAutomatically
} from "./uptimeIncident.service.js";
import { monitoringEvents } from "../realtime/eventDispatcher.js";
import { REALTIME_EVENT_TYPES } from "../realtime/eventTypes.js";

/**
 * Pure state-transition function separating availability from performance degradation.
 * Non-eligible outcomes (blocked_destination, internal_error, cancelled) never affect counters.
 */
export function computeNextMonitorState(monitor, probeResult, now = new Date()) {
  const eligible = isEligibleForAvailability(probeResult.outcome);
  const nextCheckAt = new Date(now.getTime() + (monitor.intervalSeconds || 60) * 1000);

  const baseUpdates = {
    lastCheckAt: probeResult.completedAt || now,
    lastResponseTimeMs: probeResult.responseTimeMs,
    lastStatusCode: probeResult.statusCode,
    lastOutcome: probeResult.outcome,
    lastErrorMessage: probeResult.errorMessage || null,
    nextCheckAt
  };

  if (!monitor.enabled) {
    return { updates: baseUpdates, action: "none", eligible };
  }

  if (!eligible) {
    return { updates: baseUpdates, action: "none", eligible };
  }

  if (probeResult.success) {
    const consecutiveSuccesses = (monitor.consecutiveSuccesses || 0) + 1;
    const isSlow =
      typeof monitor.responseTimeThresholdMs === "number" &&
      probeResult.responseTimeMs > monitor.responseTimeThresholdMs;

    const healthyStatus = isSlow ? "degraded" : "up";
    let nextStatus = monitor.status;
    let action = "none";

    if (monitor.status === "down") {
      if (consecutiveSuccesses >= (monitor.recoveryThreshold || 2)) {
        nextStatus = healthyStatus;
        action = "resolve_incident";
      } else {
        nextStatus = "down";
      }
    } else {
      nextStatus = healthyStatus;
    }

    return {
      eligible,
      action,
      updates: {
        ...baseUpdates,
        status: nextStatus,
        consecutiveFailures: 0,
        consecutiveSuccesses,
        firstFailureAt: null,
        lastSuccessfulCheckAt: probeResult.completedAt || now
      }
    };
  }

  // Eligible availability failure
  const consecutiveFailures = (monitor.consecutiveFailures || 0) + 1;
  const firstFailureAt = monitor.firstFailureAt || probeResult.startedAt || now;
  const reachedFailureThreshold = consecutiveFailures >= (monitor.failureThreshold || 3);

  let nextStatus = monitor.status;
  let action = "none";

  if (reachedFailureThreshold) {
    nextStatus = "down";
    action = "open_or_update_incident";
  } else if (monitor.status === "pending") {
    nextStatus = "pending";
  }

  return {
    eligible,
    action,
    firstFailureAt,
    consecutiveFailures,
    updates: {
      ...baseUpdates,
      status: nextStatus,
      consecutiveFailures,
      consecutiveSuccesses: 0,
      firstFailureAt,
      lastFailedCheckAt: probeResult.completedAt || now
    }
  };
}

/**
 * Persists a scheduled probe result atomically and applies state + incident transitions.
 * Protects against duplicate slots and stale configuration versions from in-flight probes.
 */
export async function processScheduledProbeResult(monitor, probeResult, now = new Date()) {
  const eligible = isEligibleForAvailability(probeResult.outcome);

  let checkDoc;
  try {
    checkDoc = await UptimeCheck.create({
      projectId: monitor.projectId,
      monitorId: monitor._id,
      configurationVersion: monitor.configurationVersion,
      scheduledAt: probeResult.scheduledAt,
      startedAt: probeResult.startedAt,
      completedAt: probeResult.completedAt,
      success: probeResult.success,
      eligibleForAvailability: eligible,
      isManual: false,
      statusCode: probeResult.statusCode,
      responseTimeMs: probeResult.responseTimeMs,
      outcome: probeResult.outcome,
      errorCode: probeResult.errorCode,
      errorMessage: probeResult.errorMessage
    });
  } catch (err) {
    if (err?.code === 11000) {
      return { duplicate: true, action: "none" };
    }
    throw err;
  }

  // Re-read monitor to avoid applying stale transitions after pause/edit/delete during probe.
  const latest = await UptimeMonitor.findById(monitor._id);
  if (!latest || !latest.enabled || latest.configurationVersion !== monitor.configurationVersion) {
    return { duplicate: false, staleConfig: true, check: checkDoc, action: "none" };
  }

  const transition = computeNextMonitorState(latest, probeResult, now);
  transition.updates.lastProcessedSlot = probeResult.scheduledAt;

  const updatedMonitor = await UptimeMonitor.findOneAndUpdate(
    {
      _id: latest._id,
      enabled: true,
      configurationVersion: latest.configurationVersion
    },
    { $set: transition.updates },
    { new: true }
  );

  if (!updatedMonitor) {
    return { duplicate: false, staleConfig: true, check: checkDoc, action: "none" };
  }

  if (transition.action === "open_or_update_incident") {
    await openOrUpdateMonitorIncident(
      updatedMonitor,
      probeResult,
      transition.firstFailureAt,
      transition.consecutiveFailures,
      now
    );
  } else if (transition.action === "resolve_incident") {
    await resolveMonitorIncidentAutomatically(
      updatedMonitor.projectId,
      updatedMonitor._id,
      probeResult,
      now
    );
  }

  monitoringEvents.publish({
    type: REALTIME_EVENT_TYPES.UPTIME_CHECK_COMPLETED,
    projectId: updatedMonitor.projectId,
    data: {
      monitorId: updatedMonitor._id.toString(),
      serviceName: updatedMonitor.serviceName,
      status: updatedMonitor.status,
      outcome: probeResult.outcome,
      statusCode: probeResult.statusCode,
      responseTimeMs: probeResult.responseTimeMs
    }
  });

  if (latest.status !== updatedMonitor.status) {
    monitoringEvents.publish({
      type: REALTIME_EVENT_TYPES.UPTIME_STATUS_CHANGED,
      projectId: updatedMonitor.projectId,
      data: {
        monitorId: updatedMonitor._id.toString(),
        serviceName: updatedMonitor.serviceName,
        previousStatus: latest.status,
        newStatus: updatedMonitor.status
      }
    });
  }

  return {
    duplicate: false,
    check: checkDoc,
    monitor: updatedMonitor,
    action: transition.action
  };
}
