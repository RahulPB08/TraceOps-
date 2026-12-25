import { UptimeMonitor } from "../models/UptimeMonitor.js";
import { UptimeCheck } from "../models/UptimeCheck.js";
import { env } from "../config/env.js";
import { UPTIME_LIMITS } from "../config/uptimeDefaults.js";
import { AppError } from "../utils/AppError.js";
import { escapeRegex } from "../utils/metrics.js";
import { createDestinationPolicy, DestinationBlockedError } from "../security/destinationPolicy.js";
import { executeProbe } from "./uptimeProbe.service.js";
import { isEligibleForAvailability, getEffectiveDisplayStatus } from "../utils/uptimeMetrics.js";
import { closeActiveIncidentForMonitorChange } from "./uptimeIncident.service.js";
import { getMonitorAnalyticsSummary } from "./uptimeAnalytics.service.js";

const CONFIG_RESET_FIELDS = new Set([
  "url",
  "method",
  "expectedStatusCodes",
  "intervalSeconds",
  "timeoutMs"
]);

const inFlightManualProbes = new Set();

export const sharedDestinationPolicy = createDestinationPolicy({
  nodeEnv: env.NODE_ENV,
  devAllowlist: env.UPTIME_DEV_ALLOWLIST
});

function assertSafeMonitorUrl(url, policy = sharedDestinationPolicy) {
  try {
    policy.parseAndValidateUrl(url);
  } catch (err) {
    if (err instanceof DestinationBlockedError) {
      throw new AppError(400, err.code || "BLOCKED_DESTINATION", err.message);
    }
    throw err;
  }
}

export function serializeMonitor(monitor, now = new Date()) {
  return {
    id: monitor._id.toString(),
    projectId: monitor.projectId.toString(),
    name: monitor.name,
    description: monitor.description || "",
    url: monitor.url,
    method: monitor.method,
    expectedStatusCodes: monitor.expectedStatusCodes,
    intervalSeconds: monitor.intervalSeconds,
    timeoutMs: monitor.timeoutMs,
    failureThreshold: monitor.failureThreshold,
    recoveryThreshold: monitor.recoveryThreshold,
    responseTimeThresholdMs: monitor.responseTimeThresholdMs,
    serviceName: monitor.serviceName,
    enabled: monitor.enabled,
    status: monitor.status,
    effectiveStatus: getEffectiveDisplayStatus(monitor, now),
    consecutiveFailures: monitor.consecutiveFailures,
    consecutiveSuccesses: monitor.consecutiveSuccesses,
    firstFailureAt: monitor.firstFailureAt,
    lastCheckAt: monitor.lastCheckAt,
    lastSuccessfulCheckAt: monitor.lastSuccessfulCheckAt,
    lastFailedCheckAt: monitor.lastFailedCheckAt,
    lastResponseTimeMs: monitor.lastResponseTimeMs,
    lastStatusCode: monitor.lastStatusCode,
    lastOutcome: monitor.lastOutcome,
    lastErrorMessage: monitor.lastErrorMessage,
    nextCheckAt: monitor.nextCheckAt,
    configurationVersion: monitor.configurationVersion,
    createdAt: monitor.createdAt,
    updatedAt: monitor.updatedAt
  };
}

export async function createMonitor(projectId, userId, input, policy = sharedDestinationPolicy) {
  assertSafeMonitorUrl(input.url, policy);

  const [projectCount, globalActiveCount] = await Promise.all([
    UptimeMonitor.countDocuments({ projectId }),
    input.enabled ? UptimeMonitor.countDocuments({ enabled: true }) : Promise.resolve(0)
  ]);

  if (projectCount >= UPTIME_LIMITS.MAX_MONITORS_PER_PROJECT) {
    throw new AppError(
      429,
      "MONITOR_LIMIT_REACHED",
      `Maximum ${UPTIME_LIMITS.MAX_MONITORS_PER_PROJECT} uptime monitors allowed per project`
    );
  }
  if (input.enabled && globalActiveCount >= UPTIME_LIMITS.MAX_GLOBAL_ACTIVE_MONITORS) {
    throw new AppError(
      429,
      "GLOBAL_MONITOR_LIMIT_REACHED",
      "Global active uptime monitor capacity has been reached"
    );
  }

  const monitor = await UptimeMonitor.create({
    projectId,
    createdBy: userId,
    ...input,
    status: input.enabled ? "pending" : "paused",
    nextCheckAt: new Date()
  });

  return serializeMonitor(monitor);
}

export async function listMonitors(projectId, filters = {}, now = new Date()) {
  const match = { projectId };
  if (filters.status) match.status = filters.status;
  if (typeof filters.enabled === "boolean") match.enabled = filters.enabled;
  if (filters.service) match.serviceName = filters.service;
  if (filters.search) {
    const safe = escapeRegex(filters.search);
    match.$or = [
      { name: { $regex: safe, $options: "i" } },
      { url: { $regex: safe, $options: "i" } }
    ];
  }

  const direction = filters.order === "asc" ? 1 : -1;
  const sortField = filters.sortBy || "createdAt";
  const page = filters.page || 1;
  const limit = filters.limit || UPTIME_LIMITS.DEFAULT_PAGE_LIMIT;
  const skip = (page - 1) * limit;

  const [monitors, totalItems] = await Promise.all([
    UptimeMonitor.find(match)
      .sort({ [sortField]: direction, _id: direction })
      .skip(skip)
      .limit(limit)
      .lean(),
    UptimeMonitor.countDocuments(match)
  ]);

  const monitorIds = monitors.map((m) => m._id);
  const recentChecks = monitorIds.length
    ? await UptimeCheck.find({
        projectId,
        monitorId: { $in: monitorIds },
        isManual: false
      })
        .sort({ startedAt: -1 })
        .limit(monitorIds.length * 12)
        .select({
          monitorId: 1,
          success: 1,
          eligibleForAvailability: 1,
          statusCode: 1,
          responseTimeMs: 1,
          outcome: 1,
          startedAt: 1
        })
        .lean()
    : [];

  const recentByMonitor = new Map();
  for (const check of recentChecks) {
    const key = check.monitorId.toString();
    if (!recentByMonitor.has(key)) recentByMonitor.set(key, []);
    const arr = recentByMonitor.get(key);
    if (arr.length < 12) {
      arr.push({
        startedAt: check.startedAt,
        success: check.success,
        eligibleForAvailability: check.eligibleForAvailability,
        statusCode: check.statusCode,
        responseTimeMs: check.responseTimeMs,
        outcome: check.outcome
      });
    }
  }

  return {
    items: monitors.map((m) => ({
      ...serializeMonitor(m, now),
      recentChecks: (recentByMonitor.get(m._id.toString()) || []).reverse()
    })),
    pagination: {
      page,
      limit,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / limit))
    }
  };
}

export async function getMonitorById(projectId, monitorId, filters = {}) {
  const monitor = await UptimeMonitor.findOne({ _id: monitorId, projectId }).lean();
  if (!monitor) {
    throw new AppError(404, "MONITOR_NOT_FOUND", "Uptime monitor not found");
  }
  const summary = await getMonitorAnalyticsSummary(monitor, filters);
  return {
    monitor: serializeMonitor(monitor),
    summary
  };
}

export async function updateMonitor(
  projectId,
  monitorId,
  actorId,
  updates,
  policy = sharedDestinationPolicy
) {
  const monitor = await UptimeMonitor.findOne({ _id: monitorId, projectId });
  if (!monitor) {
    throw new AppError(404, "MONITOR_NOT_FOUND", "Uptime monitor not found");
  }

  if (updates.url !== undefined) {
    assertSafeMonitorUrl(updates.url, policy);
  }

  const nextInterval = updates.intervalSeconds ?? monitor.intervalSeconds;
  const nextTimeout = updates.timeoutMs ?? monitor.timeoutMs;
  if (nextTimeout >= nextInterval * 1000) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "timeoutMs must be smaller than intervalSeconds * 1000"
    );
  }

  let resetState = false;
  for (const key of Object.keys(updates)) {
    if (CONFIG_RESET_FIELDS.has(key) && updates[key] !== undefined) {
      resetState = true;
    }
    if (updates[key] !== undefined) {
      monitor[key] = updates[key];
    }
  }

  if (resetState) {
    monitor.configurationVersion += 1;
    monitor.consecutiveFailures = 0;
    monitor.consecutiveSuccesses = 0;
    monitor.firstFailureAt = null;
    monitor.status = monitor.enabled ? "pending" : "paused";
    monitor.nextCheckAt = new Date();

    await closeActiveIncidentForMonitorChange(projectId, monitor._id, {
      timelineType: "monitor_config_changed",
      reason: "Monitor configuration changed; active availability incident closed",
      actorId
    });
  }

  await monitor.save();
  return serializeMonitor(monitor);
}

export async function setMonitorStatus(projectId, monitorId, actorId, enabled) {
  const monitor = await UptimeMonitor.findOne({ _id: monitorId, projectId });
  if (!monitor) {
    throw new AppError(404, "MONITOR_NOT_FOUND", "Uptime monitor not found");
  }

  monitor.enabled = enabled;
  if (!enabled) {
    monitor.status = "paused";
    monitor.consecutiveFailures = 0;
    monitor.consecutiveSuccesses = 0;
    monitor.firstFailureAt = null;
    await closeActiveIncidentForMonitorChange(projectId, monitor._id, {
      timelineType: "monitor_paused",
      reason: "Monitor was paused by operator",
      actorId
    });
  } else {
    monitor.status = "pending";
    monitor.nextCheckAt = new Date();
  }

  await monitor.save();
  return serializeMonitor(monitor);
}

export async function deleteMonitor(projectId, monitorId, actorId) {
  const monitor = await UptimeMonitor.findOne({ _id: monitorId, projectId });
  if (!monitor) {
    throw new AppError(404, "MONITOR_NOT_FOUND", "Uptime monitor not found");
  }

  await closeActiveIncidentForMonitorChange(projectId, monitor._id, {
    timelineType: "monitor_deleted",
    reason: "Monitor was deleted by operator; historical incident preserved",
    actorId
  });

  // Historical checks remain until TTL expires; monitor configuration is removed immediately.
  await monitor.deleteOne();
}

export async function runManualMonitorCheck(
  projectId,
  monitorId,
  policy = sharedDestinationPolicy
) {
  const monitor = await UptimeMonitor.findOne({ _id: monitorId, projectId });
  if (!monitor) {
    throw new AppError(404, "MONITOR_NOT_FOUND", "Uptime monitor not found");
  }

  const key = monitor._id.toString();
  if (inFlightManualProbes.has(key)) {
    throw new AppError(
      409,
      "PROBE_IN_PROGRESS",
      "A manual check is already running for this monitor"
    );
  }

  inFlightManualProbes.add(key);
  try {
    const result = await executeProbe(monitor, {
      destinationPolicy: policy,
      scheduledAt: new Date()
    });

    // Manual checks are diagnostic only: stored with isManual=true and never alter state counters.
    const saved = await UptimeCheck.create({
      projectId,
      monitorId: monitor._id,
      configurationVersion: monitor.configurationVersion,
      scheduledAt: result.scheduledAt,
      startedAt: result.startedAt,
      completedAt: result.completedAt,
      success: result.success,
      eligibleForAvailability: isEligibleForAvailability(result.outcome),
      isManual: true,
      statusCode: result.statusCode,
      responseTimeMs: result.responseTimeMs,
      outcome: result.outcome,
      errorCode: result.errorCode,
      errorMessage: result.errorMessage
    });

    return {
      check: {
        id: saved._id.toString(),
        startedAt: saved.startedAt,
        completedAt: saved.completedAt,
        success: saved.success,
        isManual: true,
        statusCode: saved.statusCode,
        responseTimeMs: saved.responseTimeMs,
        outcome: saved.outcome,
        errorCode: saved.errorCode,
        errorMessage: saved.errorMessage
      },
      diagnosticOnly: true
    };
  } finally {
    inFlightManualProbes.delete(key);
  }
}
