import { calculatePercentile, roundMetric } from "./metrics.js";
import { classifyServiceHealth } from "../services/serviceHealth.service.js";
import { SERVICE_HEALTH_THRESHOLDS } from "../config/healthThresholds.js";

export function makeSpanKey(traceId, spanId) {
  return `${traceId}::${spanId}`;
}

export function makeEdgeId(source, target) {
  return `${source}->${target}`;
}

function updateTimestampBounds(acc, startedAt) {
  const ts = startedAt ? new Date(startedAt).getTime() : NaN;
  if (!Number.isFinite(ts)) return;
  if (acc.firstSeenMs === null || ts < acc.firstSeenMs) acc.firstSeenMs = ts;
  if (acc.lastSeenMs === null || ts > acc.lastSeenMs) acc.lastSeenMs = ts;
}

function createStatsAccumulator() {
  return {
    requestCount: 0,
    successfulRequests: 0,
    failedRequests: 0,
    durations: [],
    firstSeenMs: null,
    lastSeenMs: null
  };
}

function recordSpanMetrics(acc, span) {
  acc.requestCount += 1;
  if (span.statusCode >= 500) {
    acc.failedRequests += 1;
  } else if (span.statusCode >= 200 && span.statusCode < 400) {
    acc.successfulRequests += 1;
  }

  if (typeof span.durationMs === "number" && Number.isFinite(span.durationMs)) {
    acc.durations.push(span.durationMs);
  }
  updateTimestampBounds(acc, span.startedAt);
}

function finalizeStats(acc) {
  const durationSum = acc.durations.reduce((sum, value) => sum + value, 0);
  const averageLatencyMs =
    acc.durations.length > 0 ? roundMetric(durationSum / acc.durations.length) : 0;
  const p95LatencyMs = calculatePercentile(acc.durations, 95);
  const errorRate =
    acc.requestCount > 0 ? roundMetric((acc.failedRequests / acc.requestCount) * 100) : 0;

  return {
    requestCount: acc.requestCount,
    successfulRequests: acc.successfulRequests,
    failedRequests: acc.failedRequests,
    errorRate,
    averageLatencyMs,
    p95LatencyMs,
    firstSeenAt: acc.firstSeenMs !== null ? new Date(acc.firstSeenMs).toISOString() : null,
    lastSeenAt: acc.lastSeenMs !== null ? new Date(acc.lastSeenMs).toISOString() : null
  };
}

/**
 * Pure map-based runtime dependency extractor.
 * Matches parent spans strictly by (traceId, parentSpanId) within one project.
 * Ignores same-service self-edges and unresolved parent references.
 */
export function buildDependencyGraph({
  spans = [],
  externalParents = [],
  minSampleForHealth = SERVICE_HEALTH_THRESHOLDS.MIN_REQUEST_SAMPLE
} = {}) {
  // Deduplicate incoming spans by (traceId, spanId) so retried events never double-count.
  const uniqueSpanMap = new Map();
  for (const span of spans) {
    if (!span?.traceId || !span?.spanId || !span?.serviceName) {
      continue;
    }
    const key = makeSpanKey(span.traceId, span.spanId);
    if (!uniqueSpanMap.has(key)) {
      uniqueSpanMap.set(key, span);
    }
  }

  // Parent lookup includes both in-range spans and boundary-crossing parents fetched separately.
  const parentMap = new Map(uniqueSpanMap);
  for (const parent of externalParents) {
    if (!parent?.traceId || !parent?.spanId || !parent?.serviceName) {
      continue;
    }
    const key = makeSpanKey(parent.traceId, parent.spanId);
    if (!parentMap.has(key)) {
      parentMap.set(key, parent);
    }
  }

  const nodeAccumulators = new Map();
  const edgeAccumulators = new Map();
  let unresolvedRelationships = 0;

  for (const span of uniqueSpanMap.values()) {
    const targetService = span.serviceName.trim();
    if (!targetService) continue;

    if (!nodeAccumulators.has(targetService)) {
      nodeAccumulators.set(targetService, {
        serviceName: targetService,
        stats: createStatsAccumulator(),
        incomingSet: new Set(),
        outgoingSet: new Set()
      });
    }
    recordSpanMetrics(nodeAccumulators.get(targetService).stats, span);

    if (!span.parentSpanId) {
      continue;
    }

    const parentKey = makeSpanKey(span.traceId, span.parentSpanId);
    const parentSpan = parentMap.get(parentKey);

    if (!parentSpan || !parentSpan.serviceName?.trim()) {
      unresolvedRelationships += 1;
      continue;
    }

    const sourceService = parentSpan.serviceName.trim();
    // Same-service parent-child spans are excluded from the default service-level graph.
    if (sourceService === targetService) {
      continue;
    }

    const edgeId = makeEdgeId(sourceService, targetService);
    if (!edgeAccumulators.has(edgeId)) {
      edgeAccumulators.set(edgeId, {
        id: edgeId,
        source: sourceService,
        target: targetService,
        stats: createStatsAccumulator()
      });
    }

    recordSpanMetrics(edgeAccumulators.get(edgeId).stats, span);

    if (!nodeAccumulators.has(sourceService)) {
      nodeAccumulators.set(sourceService, {
        serviceName: sourceService,
        stats: createStatsAccumulator(),
        incomingSet: new Set(),
        outgoingSet: new Set()
      });
    }

    nodeAccumulators.get(sourceService).outgoingSet.add(targetService);
    nodeAccumulators.get(targetService).incomingSet.add(sourceService);
  }

  const nodes = Array.from(nodeAccumulators.values())
    .map((entry) => {
      const stats = finalizeStats(entry.stats);
      const healthStatus = classifyServiceHealth(stats, {
        ...SERVICE_HEALTH_THRESHOLDS,
        MIN_REQUEST_SAMPLE: minSampleForHealth
      });

      return {
        id: entry.serviceName,
        serviceName: entry.serviceName,
        ...stats,
        incomingDependencies: entry.incomingSet.size,
        outgoingDependencies: entry.outgoingSet.size,
        healthStatus
      };
    })
    .sort((a, b) => a.serviceName.localeCompare(b.serviceName));

  const edges = Array.from(edgeAccumulators.values())
    .map((entry) => {
      const stats = finalizeStats(entry.stats);
      const healthStatus = classifyServiceHealth(stats, {
        ...SERVICE_HEALTH_THRESHOLDS,
        MIN_REQUEST_SAMPLE: minSampleForHealth
      });

      return {
        id: entry.id,
        source: entry.source,
        target: entry.target,
        ...stats,
        healthStatus
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  return { nodes, edges, unresolvedRelationships };
}

export function summarizeGraph(nodes, edges, unresolvedRelationships = 0) {
  const counts = { healthy: 0, warning: 0, critical: 0, unknown: 0 };
  for (const node of nodes) {
    if (counts[node.healthStatus] !== undefined) {
      counts[node.healthStatus] += 1;
    }
  }

  return {
    totalServices: nodes.length,
    totalDependencies: edges.length,
    healthyServices: counts.healthy,
    warningServices: counts.warning,
    criticalServices: counts.critical,
    unknownServices: counts.unknown,
    unresolvedRelationships
  };
}
