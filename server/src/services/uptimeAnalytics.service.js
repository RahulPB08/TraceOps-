import { UptimeMonitor } from "../models/UptimeMonitor.js";
import { UptimeCheck } from "../models/UptimeCheck.js";
import { Incident } from "../models/Incident.js";
import { UPTIME_LIMITS } from "../config/uptimeDefaults.js";
import { AppError } from "../utils/AppError.js";
import { getTimeRangeBounds, calculatePercentile, roundMetric } from "../utils/metrics.js";
import {
  calculateObservedAvailability,
  calculateExpectedChecks,
  calculateMonitoringCoverage,
  getEffectiveDisplayStatus
} from "../utils/uptimeMetrics.js";

function resolveWindow(filters = {}) {
  if (filters.from && filters.to) {
    return {
      range: filters.range || null,
      from: new Date(filters.from),
      to: new Date(filters.to)
    };
  }
  return getTimeRangeBounds(filters.range || "24h");
}

function getBucketDurationMs(rangeMs) {
  if (rangeMs <= 60 * 60 * 1000) return 5 * 60 * 1000;
  if (rangeMs <= 24 * 60 * 60 * 1000) return 60 * 60 * 1000;
  return 6 * 60 * 60 * 1000;
}

export async function getUptimeOverview(projectId, filters = {}, now = new Date()) {
  const window = resolveWindow(filters);
  const [monitors, checkRows, activeAvailabilityIncidents] = await Promise.all([
    UptimeMonitor.find({ projectId }).lean(),
    UptimeCheck.aggregate([
      {
        $match: {
          projectId,
          isManual: false,
          startedAt: { $gte: window.from, $lte: window.to }
        }
      },
      {
        $group: {
          _id: null,
          totalEligible: { $sum: { $cond: ["$eligibleForAvailability", 1, 0] } },
          successfulEligible: {
            $sum: {
              $cond: [{ $and: ["$eligibleForAvailability", "$success"] }, 1, 0]
            }
          },
          monitoringErrors: { $sum: { $cond: ["$eligibleForAvailability", 0, 1] } }
        }
      }
    ]),
    Incident.countDocuments({
      projectId,
      sourceType: "uptime_monitor",
      active: true
    })
  ]);

  const statusCounts = {
    totalMonitors: monitors.length,
    enabledMonitors: 0,
    upMonitors: 0,
    downMonitors: 0,
    degradedMonitors: 0,
    pendingMonitors: 0,
    unknownMonitors: 0,
    pausedMonitors: 0
  };

  let expectedChecksTotal = 0;
  let hasCoverageBasis = false;

  for (const m of monitors) {
    if (m.enabled) statusCounts.enabledMonitors += 1;
    const effective = getEffectiveDisplayStatus(m, now);
    if (effective === "up") statusCounts.upMonitors += 1;
    else if (effective === "down") statusCounts.downMonitors += 1;
    else if (effective === "degraded") statusCounts.degradedMonitors += 1;
    else if (effective === "pending") statusCounts.pendingMonitors += 1;
    else if (effective === "paused") statusCounts.pausedMonitors += 1;
    else statusCounts.unknownMonitors += 1;

    const exp = calculateExpectedChecks(m, window.from, window.to);
    if (exp !== null) {
      expectedChecksTotal += exp;
      hasCoverageBasis = true;
    }
  }

  const agg = checkRows[0] || {
    totalEligible: 0,
    successfulEligible: 0,
    monitoringErrors: 0
  };

  return {
    range: window.range,
    from: window.from.toISOString(),
    to: window.to.toISOString(),
    ...statusCounts,
    eligibleChecks: agg.totalEligible,
    successfulChecks: agg.successfulEligible,
    failedChecks: Math.max(0, agg.totalEligible - agg.successfulEligible),
    monitoringErrors: agg.monitoringErrors,
    observedAvailabilityPercent: calculateObservedAvailability(
      agg.successfulEligible,
      agg.totalEligible
    ),
    monitoringCoveragePercent: hasCoverageBasis
      ? calculateMonitoringCoverage(agg.totalEligible, expectedChecksTotal)
      : null,
    activeAvailabilityIncidents,
    generatedAt: now.toISOString()
  };
}

export async function getMonitorAnalyticsSummary(monitor, filters = {}, now = new Date()) {
  const window = resolveWindow(filters);
  const checks = await UptimeCheck.find({
    projectId: monitor.projectId,
    monitorId: monitor._id,
    isManual: false,
    startedAt: { $gte: window.from, $lte: window.to }
  })
    .sort({ startedAt: -1 })
    .limit(UPTIME_LIMITS.MAX_ANALYTICS_SAMPLE)
    .select({ success: 1, eligibleForAvailability: 1, responseTimeMs: 1, outcome: 1, startedAt: 1 })
    .lean();

  const outageStats = await Incident.aggregate([
    {
      $match: {
        projectId: monitor.projectId,
        monitorId: monitor._id,
        sourceType: "uptime_monitor",
        detectedAt: { $gte: window.from, $lte: window.to }
      }
    },
    {
      $group: {
        _id: null,
        outageCount: { $sum: 1 },
        totalOutageMs: { $sum: { $ifNull: ["$durationMs", 0] } }
      }
    }
  ]);

  let eligibleChecks = 0;
  let successfulChecks = 0;
  let failedChecks = 0;
  let monitoringErrors = 0;
  const successLatencies = [];

  for (const c of checks) {
    if (!c.eligibleForAvailability) {
      monitoringErrors += 1;
      continue;
    }
    eligibleChecks += 1;
    if (c.success) {
      successfulChecks += 1;
      successLatencies.push(c.responseTimeMs);
    } else {
      failedChecks += 1;
    }
  }

  const expectedChecks = calculateExpectedChecks(monitor, window.from, window.to);
  const avgResponseTimeMs =
    successLatencies.length > 0
      ? roundMetric(successLatencies.reduce((s, v) => s + v, 0) / successLatencies.length)
      : null;

  return {
    range: window.range,
    from: window.from.toISOString(),
    to: window.to.toISOString(),
    effectiveStatus: getEffectiveDisplayStatus(monitor, now),
    eligibleChecks,
    successfulChecks,
    failedChecks,
    monitoringErrors,
    observedAvailabilityPercent: calculateObservedAvailability(successfulChecks, eligibleChecks),
    monitoringCoveragePercent: calculateMonitoringCoverage(eligibleChecks, expectedChecks),
    expectedChecks,
    responseTimeBasis: "successful_checks_only",
    avgResponseTimeMs,
    p95ResponseTimeMs:
      successLatencies.length > 0 ? calculatePercentile(successLatencies, 95) : null,
    minResponseTimeMs: successLatencies.length > 0 ? Math.min(...successLatencies) : null,
    maxResponseTimeMs: successLatencies.length > 0 ? Math.max(...successLatencies) : null,
    latestResponseTimeMs: monitor.lastResponseTimeMs,
    confirmedOutageCount: outageStats[0]?.outageCount || 0,
    confirmedOutageDurationMs: outageStats[0]?.totalOutageMs || 0
  };
}

export async function getMonitorChecks(projectId, monitorId, filters = {}) {
  const window = resolveWindow(filters);
  const match = {
    projectId,
    monitorId,
    startedAt: { $gte: window.from, $lte: window.to }
  };

  if (filters.outcome) match.outcome = filters.outcome;
  if (typeof filters.statusCode === "number") match.statusCode = filters.statusCode;
  if (filters.includeManual === false) match.isManual = false;

  const direction = filters.order === "asc" ? 1 : -1;
  const sortField = filters.sortBy || "startedAt";
  const page = filters.page || 1;
  const limit = filters.limit || UPTIME_LIMITS.DEFAULT_PAGE_LIMIT;
  const skip = (page - 1) * limit;

  const [items, totalItems] = await Promise.all([
    UptimeCheck.find(match)
      .sort({ [sortField]: direction, _id: direction })
      .skip(skip)
      .limit(limit)
      .lean(),
    UptimeCheck.countDocuments(match)
  ]);

  return {
    range: window.range,
    from: window.from.toISOString(),
    to: window.to.toISOString(),
    items: items.map((c) => ({
      id: c._id.toString(),
      scheduledAt: c.scheduledAt,
      startedAt: c.startedAt,
      completedAt: c.completedAt,
      success: c.success,
      eligibleForAvailability: c.eligibleForAvailability,
      isManual: c.isManual,
      statusCode: c.statusCode,
      responseTimeMs: c.responseTimeMs,
      outcome: c.outcome,
      errorCode: c.errorCode,
      errorMessage: c.errorMessage
    })),
    pagination: {
      page,
      limit,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / limit))
    }
  };
}

export async function getMonitorTimeseries(projectId, monitorId, filters = {}) {
  const monitor = await UptimeMonitor.findOne({ _id: monitorId, projectId }).lean();
  if (!monitor) {
    throw new AppError(404, "MONITOR_NOT_FOUND", "Uptime monitor not found");
  }

  const window = resolveWindow(filters);
  const rangeMs = Math.max(60000, window.to.getTime() - window.from.getTime());
  const bucketMs = getBucketDurationMs(rangeMs);

  const checks = await UptimeCheck.find({
    projectId,
    monitorId,
    isManual: false,
    startedAt: { $gte: window.from, $lte: window.to }
  })
    .sort({ startedAt: 1 })
    .limit(UPTIME_LIMITS.MAX_ANALYTICS_SAMPLE)
    .select({ startedAt: 1, success: 1, eligibleForAvailability: 1, responseTimeMs: 1 })
    .lean();

  const bucketMap = new Map();
  const startBucket = Math.floor(window.from.getTime() / bucketMs) * bucketMs;
  const endBucket = Math.floor(window.to.getTime() / bucketMs) * bucketMs;

  for (let ts = startBucket; ts <= endBucket; ts += bucketMs) {
    bucketMap.set(ts, {
      timestamp: new Date(ts).toISOString(),
      successfulChecks: 0,
      failedChecks: 0,
      monitoringErrors: 0,
      latencies: []
    });
  }

  for (const c of checks) {
    const key = Math.floor(new Date(c.startedAt).getTime() / bucketMs) * bucketMs;
    const bucket = bucketMap.get(key);
    if (!bucket) continue;
    if (!c.eligibleForAvailability) {
      bucket.monitoringErrors += 1;
    } else if (c.success) {
      bucket.successfulChecks += 1;
      bucket.latencies.push(c.responseTimeMs);
    } else {
      bucket.failedChecks += 1;
    }
  }

  const points = Array.from(bucketMap.values()).map((b) => {
    const eligible = b.successfulChecks + b.failedChecks;
    return {
      timestamp: b.timestamp,
      successfulChecks: b.successfulChecks,
      failedChecks: b.failedChecks,
      monitoringErrors: b.monitoringErrors,
      eligibleChecks: eligible,
      availabilityPercent: calculateObservedAvailability(b.successfulChecks, eligible),
      avgResponseTimeMs:
        b.latencies.length > 0
          ? roundMetric(b.latencies.reduce((s, v) => s + v, 0) / b.latencies.length)
          : null,
      p95ResponseTimeMs: b.latencies.length > 0 ? calculatePercentile(b.latencies, 95) : null
    };
  });

  return {
    range: window.range,
    from: window.from.toISOString(),
    to: window.to.toISOString(),
    bucketMs,
    responseTimeThresholdMs: monitor.responseTimeThresholdMs,
    points
  };
}

export async function getMonitorOutages(projectId, monitorId, filters = {}) {
  const window = resolveWindow(filters);
  const items = await Incident.find({
    projectId,
    monitorId,
    sourceType: "uptime_monitor",
    detectedAt: { $gte: window.from, $lte: window.to }
  })
    .sort({ detectedAt: -1 })
    .limit(100)
    .lean();

  return {
    range: window.range,
    from: window.from.toISOString(),
    to: window.to.toISOString(),
    outages: items.map((inc) => ({
      incidentId: inc._id.toString(),
      title: inc.title,
      status: inc.status,
      severity: inc.severity,
      reason: inc.description,
      startedAt: inc.startedAt,
      detectedAt: inc.detectedAt,
      resolvedAt: inc.resolvedAt,
      resolutionType: inc.resolutionType,
      durationMs:
        inc.status === "resolved" && typeof inc.durationMs === "number"
          ? inc.durationMs
          : Math.max(0, Date.now() - new Date(inc.detectedAt).getTime())
    }))
  };
}

export async function getUptimeSummaryByService(projectId, now = new Date()) {
  const [monitors, activeIncidents] = await Promise.all([
    UptimeMonitor.find({ projectId, serviceName: { $ne: null } }).lean(),
    Incident.aggregate([
      {
        $match: {
          projectId,
          sourceType: "uptime_monitor",
          active: true,
          serviceName: { $ne: null }
        }
      },
      { $group: { _id: "$serviceName", count: { $sum: 1 } } }
    ])
  ]);

  const incidentMap = new Map(activeIncidents.map((r) => [r._id, r.count]));
  const map = new Map();

  for (const m of monitors) {
    const status = getEffectiveDisplayStatus(m, now);
    if (!map.has(m.serviceName)) {
      map.set(m.serviceName, {
        totalMonitors: 0,
        upMonitors: 0,
        downMonitors: 0,
        degradedMonitors: 0,
        latestResponseTimeMs: null,
        lastSuccessfulCheckAt: null,
        activeAvailabilityIncidents: incidentMap.get(m.serviceName) || 0,
        status: "unknown"
      });
    }
    const bucket = map.get(m.serviceName);
    bucket.totalMonitors += 1;
    if (status === "up") bucket.upMonitors += 1;
    else if (status === "down") bucket.downMonitors += 1;
    else if (status === "degraded") bucket.degradedMonitors += 1;

    if (typeof m.lastResponseTimeMs === "number") {
      bucket.latestResponseTimeMs =
        bucket.latestResponseTimeMs === null
          ? m.lastResponseTimeMs
          : Math.max(bucket.latestResponseTimeMs, m.lastResponseTimeMs);
    }
    if (m.lastSuccessfulCheckAt) {
      if (
        !bucket.lastSuccessfulCheckAt ||
        new Date(m.lastSuccessfulCheckAt) > new Date(bucket.lastSuccessfulCheckAt)
      ) {
        bucket.lastSuccessfulCheckAt = m.lastSuccessfulCheckAt;
      }
    }
  }

  for (const bucket of map.values()) {
    if (bucket.downMonitors > 0) bucket.status = "down";
    else if (bucket.degradedMonitors > 0) bucket.status = "degraded";
    else if (bucket.upMonitors > 0) bucket.status = "up";
    else bucket.status = "unknown";
  }

  return map;
}
