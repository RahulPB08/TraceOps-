import { SDKInstance } from "../models/SDKInstance.js";
import { SDK_HEALTH_LIMITS, SDK_HEALTH_THRESHOLDS } from "../config/sdkHealthDefaults.js";
import { AppError } from "../utils/AppError.js";
import { computeDerivedMetrics } from "../utils/diagnosticMetrics.js";
import { classifySdkHealthWithReasons } from "./sdkHealthClassification.service.js";

function serializeInstance(doc, now = new Date()) {
  const classification = classifySdkHealthWithReasons(doc, now);
  const counters = doc.counters || {};
  const queue = doc.queue || {};
  const droppedByReason = doc.droppedByReason || {};
  const timestamps = doc.timestamps || {};

  return {
    instanceId: doc.instanceId,
    serviceName: doc.serviceName,
    sdkVersion: doc.sdkVersion,
    startedAt: doc.startedAt,
    firstSeenAt: doc.firstSeenAt,
    lastSeenAt: doc.lastSeenAt,
    lastReportedAt: doc.lastReportedAt,
    shutdownReportedAt: doc.shutdownReportedAt || null,
    reportIntervalMs: doc.reportIntervalMs,
    lastSequence: doc.lastSequence,
    healthStatus: classification.status,
    healthReasons: classification.reasons,
    isStale: classification.isStale,
    staleThresholdMs: classification.staleThresholdMs,
    counters,
    droppedByReason,
    queue,
    timestamps,
    metrics: computeDerivedMetrics(counters, queue)
  };
}

function aggregateStatusCounts(instances) {
  const counts = {
    totalInstances: instances.length,
    healthyInstances: 0,
    degradedInstances: 0,
    criticalInstances: 0,
    staleInstances: 0,
    stoppedInstances: 0,
    unknownInstances: 0
  };

  for (const inst of instances) {
    switch (inst.healthStatus) {
      case "healthy":
        counts.healthyInstances += 1;
        break;
      case "degraded":
        counts.degradedInstances += 1;
        break;
      case "critical":
        counts.criticalInstances += 1;
        break;
      case "stale":
        counts.staleInstances += 1;
        break;
      case "stopped":
        counts.stoppedInstances += 1;
        break;
      default:
        counts.unknownInstances += 1;
        break;
    }
  }

  return counts;
}

function deriveServiceSdkStatus(bucket) {
  if (bucket.criticalInstances > 0) return "critical";
  if (bucket.degradedInstances > 0 || bucket.staleInstances > 0) return "degraded";
  if (bucket.healthyInstances > 0) return "healthy";
  if (bucket.stoppedInstances > 0) return "stopped";
  return "unknown";
}

export async function getSdkHealthOverview(projectId, now = new Date()) {
  const docs = await SDKInstance.find({ projectId })
    .sort({ lastSeenAt: -1 })
    .limit(SDK_HEALTH_LIMITS.MAX_INSTANCES_PER_PROJECT)
    .lean();

  const instances = docs.map((doc) => serializeInstance(doc, now));
  const counts = aggregateStatusCounts(instances);

  // Sum raw cumulative lifetime counters first, then compute derived percentages.
  const totals = {
    eventsCollected: 0,
    eventsDelivered: 0,
    eventsDropped: 0,
    queuedEvents: 0,
    inFlightEvents: 0,
    batchAttempts: 0,
    successfulBatches: 0,
    failedBatches: 0,
    retryAttempts: 0,
    timeouts: 0,
    networkFailures: 0,
    httpRejections: 0,
    capacity: 0
  };
  const droppedByReason = {
    queueOverflow: 0,
    retryExhausted: 0,
    permanentRejection: 0,
    shutdownTimeout: 0
  };

  const services = new Set();
  const sdkVersions = new Set();

  for (const inst of instances) {
    services.add(inst.serviceName);
    sdkVersions.add(inst.sdkVersion);

    totals.eventsCollected += inst.counters.eventsCollected || 0;
    totals.eventsDelivered += inst.counters.eventsDelivered || 0;
    totals.eventsDropped += inst.counters.eventsDropped || 0;
    totals.queuedEvents += inst.counters.queuedEvents || 0;
    totals.inFlightEvents += inst.counters.inFlightEvents || 0;
    totals.batchAttempts += inst.counters.batchAttempts || 0;
    totals.successfulBatches += inst.counters.successfulBatches || 0;
    totals.failedBatches += inst.counters.failedBatches || 0;
    totals.retryAttempts += inst.counters.retryAttempts || 0;
    totals.timeouts += inst.counters.timeouts || 0;
    totals.networkFailures += inst.counters.networkFailures || 0;
    totals.httpRejections += inst.counters.httpRejections || 0;
    totals.capacity += inst.queue.capacity || 0;

    droppedByReason.queueOverflow += inst.droppedByReason.queueOverflow || 0;
    droppedByReason.retryExhausted += inst.droppedByReason.retryExhausted || 0;
    droppedByReason.permanentRejection += inst.droppedByReason.permanentRejection || 0;
    droppedByReason.shutdownTimeout += inst.droppedByReason.shutdownTimeout || 0;
  }

  const hasReliabilityRisk =
    counts.criticalInstances > 0 ||
    counts.degradedInstances > 0 ||
    counts.staleInstances > 0 ||
    totals.eventsDropped > 0;

  return {
    scopeLabel: "lifetime_cumulative",
    ...counts,
    reportingInstances:
      counts.healthyInstances + counts.degradedInstances + counts.criticalInstances,
    hasReliabilityRisk,
    counters: {
      eventsCollected: totals.eventsCollected,
      eventsDelivered: totals.eventsDelivered,
      eventsDropped: totals.eventsDropped,
      queuedEvents: totals.queuedEvents,
      inFlightEvents: totals.inFlightEvents,
      batchAttempts: totals.batchAttempts,
      successfulBatches: totals.successfulBatches,
      failedBatches: totals.failedBatches,
      retryAttempts: totals.retryAttempts,
      timeouts: totals.timeouts,
      networkFailures: totals.networkFailures,
      httpRejections: totals.httpRejections
    },
    droppedByReason,
    metrics: computeDerivedMetrics(totals, { capacity: totals.capacity }),
    availableServices: Array.from(services).sort(),
    availableSdkVersions: Array.from(sdkVersions).sort(),
    thresholds: SDK_HEALTH_THRESHOLDS,
    generatedAt: now.toISOString()
  };
}

function getSortValue(item, sortBy) {
  switch (sortBy) {
    case "eventsDropped":
      return item.counters.eventsDropped || 0;
    case "consecutiveFailures":
      return item.counters.consecutiveFailures || 0;
    case "queuedEvents":
      return item.counters.queuedEvents || 0;
    case "serviceName":
      return item.serviceName;
    default:
      return new Date(item.lastSeenAt).getTime();
  }
}

export async function listSdkInstances(projectId, filters = {}, now = new Date()) {
  const docs = await SDKInstance.find({ projectId })
    .sort({ lastSeenAt: -1 })
    .limit(SDK_HEALTH_LIMITS.MAX_INSTANCES_PER_PROJECT)
    .lean();

  let items = docs.map((doc) => serializeInstance(doc, now));

  if (filters.service) {
    items = items.filter((item) => item.serviceName === filters.service);
  }
  if (filters.healthStatus) {
    items = items.filter((item) => item.healthStatus === filters.healthStatus);
  }
  if (filters.sdkVersion) {
    items = items.filter((item) => item.sdkVersion === filters.sdkVersion);
  }
  if (filters.search) {
    const q = filters.search.toLowerCase();
    items = items.filter(
      (item) =>
        item.instanceId.toLowerCase().includes(q) || item.serviceName.toLowerCase().includes(q)
    );
  }

  const sortBy = filters.sortBy || "lastSeenAt";
  const direction = filters.order === "asc" ? 1 : -1;
  items.sort((a, b) => {
    const av = getSortValue(a, sortBy);
    const bv = getSortValue(b, sortBy);
    if (av < bv) return -1 * direction;
    if (av > bv) return 1 * direction;
    return 0;
  });

  const page = filters.page || 1;
  const limit = filters.limit || SDK_HEALTH_LIMITS.DEFAULT_PAGE_LIMIT;
  const totalItems = items.length;
  const skip = (page - 1) * limit;

  return {
    items: items.slice(skip, skip + limit),
    pagination: {
      page,
      limit,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / limit))
    },
    scopeLabel: "lifetime_cumulative",
    generatedAt: now.toISOString()
  };
}

export async function getSdkInstanceById(projectId, instanceId, now = new Date()) {
  const doc = await SDKInstance.findOne({ projectId, instanceId }).lean();
  if (!doc) {
    throw new AppError(404, "SDK_INSTANCE_NOT_FOUND", `SDK instance '${instanceId}' was not found`);
  }
  return serializeInstance(doc, now);
}

export async function getSdkHealthSummaryByService(projectId, now = new Date()) {
  const docs = await SDKInstance.find({ projectId })
    .limit(SDK_HEALTH_LIMITS.MAX_INSTANCES_PER_PROJECT)
    .lean();

  const map = new Map();
  for (const doc of docs) {
    const { status } = classifySdkHealthWithReasons(doc, now);
    if (!map.has(doc.serviceName)) {
      map.set(doc.serviceName, {
        totalInstances: 0,
        reportingInstances: 0,
        healthyInstances: 0,
        degradedInstances: 0,
        criticalInstances: 0,
        staleInstances: 0,
        stoppedInstances: 0,
        status: "unknown"
      });
    }
    const bucket = map.get(doc.serviceName);
    bucket.totalInstances += 1;
    if (status === "healthy") {
      bucket.healthyInstances += 1;
      bucket.reportingInstances += 1;
    } else if (status === "degraded") {
      bucket.degradedInstances += 1;
      bucket.reportingInstances += 1;
    } else if (status === "critical") {
      bucket.criticalInstances += 1;
      bucket.reportingInstances += 1;
    } else if (status === "stale") {
      bucket.staleInstances += 1;
    } else if (status === "stopped") {
      bucket.stoppedInstances += 1;
    }
  }

  for (const bucket of map.values()) {
    bucket.status = deriveServiceSdkStatus(bucket);
  }

  return map;
}
