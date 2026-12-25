import { RequestEvent } from "../models/RequestEvent.js";
import { AppError } from "../utils/AppError.js";
import { getTimeRangeBounds, calculatePercentile, roundMetric } from "../utils/metrics.js";
import { buildDependencyGraph, makeSpanKey, summarizeGraph } from "../utils/dependencyGraph.js";
import { classifyServiceHealth } from "./serviceHealth.service.js";
import { DEPENDENCY_QUERY_LIMITS, SERVICE_HEALTH_THRESHOLDS } from "../config/healthThresholds.js";
import { getEndpointAnalytics, listRequests } from "./analytics.service.js";
import { getActiveIncidentCountsByService } from "./incident.service.js";
import { getSdkHealthSummaryByService } from "./sdkHealth.service.js";
import { getUptimeSummaryByService } from "./uptimeAnalytics.service.js";

function resolveWindow(filters) {
  if (filters.from && filters.to) {
    return {
      range: filters.range || null,
      from: filters.from,
      to: filters.to
    };
  }

  const bounds = getTimeRangeBounds(filters.range || "24h");
  return {
    range: bounds.range,
    from: bounds.from,
    to: bounds.to
  };
}

function getEffectiveRangeToken(window) {
  if (window.range) return window.range;
  const durationMs = window.to.getTime() - window.from.getTime();
  if (durationMs <= 15 * 60 * 1000) return "15m";
  if (durationMs <= 60 * 60 * 1000) return "1h";
  if (durationMs <= 24 * 60 * 60 * 1000) return "24h";
  return "7d";
}

async function fetchExternalParents(projectId, spans) {
  const inRangeKeys = new Set(spans.map((s) => makeSpanKey(s.traceId, s.spanId)));
  const missingPairs = new Map();

  for (const span of spans) {
    if (!span.parentSpanId) continue;
    const parentKey = makeSpanKey(span.traceId, span.parentSpanId);
    if (!inRangeKeys.has(parentKey) && !missingPairs.has(parentKey)) {
      missingPairs.set(parentKey, { traceId: span.traceId, spanId: span.parentSpanId });
    }
  }

  if (missingPairs.size === 0) {
    return [];
  }

  const pairs = Array.from(missingPairs.values());
  const batchSize = DEPENDENCY_QUERY_LIMITS.PARENT_LOOKUP_BATCH_SIZE;
  const results = [];

  for (let i = 0; i < pairs.length; i += batchSize) {
    const chunk = pairs.slice(i, i + batchSize);
    const docs = await RequestEvent.find({
      projectId,
      $or: chunk
    })
      .select({ _id: 0, traceId: 1, spanId: 1, serviceName: 1 })
      .lean();
    results.push(...docs);
  }

  return results;
}

async function loadScopedGraphData(projectId, window) {
  const match = {
    projectId,
    startedAt: { $gte: window.from, $lte: window.to }
  };

  const maxEvents = DEPENDENCY_QUERY_LIMITS.MAX_EVENTS;
  const spans = await RequestEvent.find(match)
    .sort({ startedAt: -1 })
    .limit(maxEvents + 1)
    .select({
      _id: 0,
      eventId: 1,
      requestId: 1,
      traceId: 1,
      spanId: 1,
      parentSpanId: 1,
      serviceName: 1,
      method: 1,
      route: 1,
      statusCode: 1,
      durationMs: 1,
      outcome: 1,
      startedAt: 1,
      completedAt: 1
    })
    .lean();

  const truncatedByEvents = spans.length > maxEvents;
  const boundedSpans = truncatedByEvents ? spans.slice(0, maxEvents) : spans;

  const externalParents = await fetchExternalParents(projectId, boundedSpans);
  const { nodes, edges, unresolvedRelationships } = buildDependencyGraph({
    spans: boundedSpans,
    externalParents
  });

  return {
    boundedSpans,
    externalParents,
    nodes,
    edges,
    unresolvedRelationships,
    truncated: truncatedByEvents
  };
}

export async function getDependencyGraph(projectId, filters = {}) {
  const window = resolveWindow(filters);
  const [
    { nodes, edges, unresolvedRelationships, truncated },
    incidentCounts,
    sdkHealthByService,
    uptimeByService
  ] = await Promise.all([
    loadScopedGraphData(projectId, window),
    getActiveIncidentCountsByService(projectId),
    getSdkHealthSummaryByService(projectId),
    getUptimeSummaryByService(projectId)
  ]);

  const enrichedNodes = nodes.map((node) => {
    const inc = incidentCounts.get(node.serviceName);
    const sdkHealth = sdkHealthByService.get(node.serviceName) || {
      totalInstances: 0,
      reportingInstances: 0,
      healthyInstances: 0,
      degradedInstances: 0,
      criticalInstances: 0,
      staleInstances: 0,
      stoppedInstances: 0,
      status: "unknown"
    };
    const uptime = uptimeByService.get(node.serviceName) || {
      totalMonitors: 0,
      upMonitors: 0,
      downMonitors: 0,
      degradedMonitors: 0,
      latestResponseTimeMs: null,
      lastSuccessfulCheckAt: null,
      activeAvailabilityIncidents: 0,
      status: "unknown"
    };
    return {
      ...node,
      activeIncidentCount: inc?.activeIncidentCount || 0,
      criticalIncidentCount: inc?.criticalIncidentCount || 0,
      sdkHealth,
      uptime
    };
  });

  const completeSummary = summarizeGraph(enrichedNodes, edges, unresolvedRelationships);

  let filteredNodes = enrichedNodes;
  let filteredEdges = edges;

  if (typeof filters.minRequests === "number") {
    filteredEdges = filteredEdges.filter((edge) => edge.requestCount >= filters.minRequests);
  }

  if (filters.healthStatus) {
    filteredNodes = filteredNodes.filter((node) => node.healthStatus === filters.healthStatus);
  }

  if (filters.service) {
    const query = filters.service.toLowerCase();
    const matchedIds = new Set(
      filteredNodes
        .filter((node) => node.serviceName.toLowerCase().includes(query))
        .map((node) => node.id)
    );

    // Keep immediate neighbor nodes connected to matching services so dependencies stay legible.
    const neighborIds = new Set(matchedIds);
    for (const edge of filteredEdges) {
      if (matchedIds.has(edge.source) || matchedIds.has(edge.target)) {
        neighborIds.add(edge.source);
        neighborIds.add(edge.target);
      }
    }

    filteredNodes = filteredNodes.filter((node) => neighborIds.has(node.id));
  }

  // Enforce bounded graph response sizes and never emit dangling edges.
  let truncatedGraph = truncated;
  if (filteredNodes.length > DEPENDENCY_QUERY_LIMITS.MAX_NODES) {
    filteredNodes = filteredNodes.slice(0, DEPENDENCY_QUERY_LIMITS.MAX_NODES);
    truncatedGraph = true;
  }

  const allowedNodeIds = new Set(filteredNodes.map((node) => node.id));
  filteredEdges = filteredEdges.filter(
    (edge) => allowedNodeIds.has(edge.source) && allowedNodeIds.has(edge.target)
  );

  if (filteredEdges.length > DEPENDENCY_QUERY_LIMITS.MAX_EDGES) {
    filteredEdges = filteredEdges.slice(0, DEPENDENCY_QUERY_LIMITS.MAX_EDGES);
    truncatedGraph = true;
  }

  const summary = summarizeGraph(filteredNodes, filteredEdges, unresolvedRelationships);

  return {
    nodes: filteredNodes,
    edges: filteredEdges,
    summary,
    metadata: {
      from: window.from.toISOString(),
      to: window.to.toISOString(),
      generatedAt: new Date().toISOString(),
      truncated: truncatedGraph,
      completeSummary,
      isFiltered: Boolean(filters.service || filters.healthStatus || filters.minRequests),
      thresholds: SERVICE_HEALTH_THRESHOLDS,
      timestampBasis: "startedAt"
    }
  };
}

export async function getServiceDetails(projectId, serviceName, filters = {}) {
  const window = resolveWindow(filters);
  const { boundedSpans, nodes, edges } = await loadScopedGraphData(projectId, window);

  const node = nodes.find((n) => n.serviceName === serviceName);
  if (!node) {
    throw new AppError(404, "SERVICE_NOT_FOUND", `Service '${serviceName}' was not found`);
  }

  const incomingDependencies = edges
    .filter((edge) => edge.target === serviceName)
    .map((edge) => ({
      source: edge.source,
      requestCount: edge.requestCount,
      errorRate: edge.errorRate,
      averageLatencyMs: edge.averageLatencyMs,
      p95LatencyMs: edge.p95LatencyMs
    }));

  const outgoingDependencies = edges
    .filter((edge) => edge.source === serviceName)
    .map((edge) => ({
      target: edge.target,
      requestCount: edge.requestCount,
      errorRate: edge.errorRate,
      averageLatencyMs: edge.averageLatencyMs,
      p95LatencyMs: edge.p95LatencyMs
    }));

  const rangeToken = getEffectiveRangeToken(window);

  // Reuse existing analytics services instead of duplicating endpoint/request queries.
  const [endpointData, recentFailures] = await Promise.all([
    getEndpointAnalytics(projectId, {
      range: rangeToken,
      service: serviceName,
      sortBy: "totalRequests",
      order: "desc",
      limit: 10
    }),
    listRequests(projectId, {
      range: rangeToken,
      service: serviceName,
      status: "5xx",
      sortBy: "startedAt",
      order: "desc",
      page: 1,
      limit: 10
    })
  ]);

  const relatedTraceIds = Array.from(
    new Set(boundedSpans.filter((s) => s.serviceName === serviceName).map((s) => s.traceId))
  ).slice(0, 10);

  return {
    service: node,
    incomingDependencies,
    outgoingDependencies,
    topEndpoints: endpointData.endpoints,
    recentFailedRequests: recentFailures.items,
    relatedTraceIds,
    metadata: {
      from: window.from.toISOString(),
      to: window.to.toISOString(),
      generatedAt: new Date().toISOString()
    }
  };
}

export async function getDependencyDetails(projectId, filters) {
  const window = resolveWindow(filters);
  const { boundedSpans, externalParents } = await loadScopedGraphData(projectId, window);

  const parentMap = new Map();
  for (const span of [...boundedSpans, ...externalParents]) {
    if (span?.traceId && span?.spanId && span?.serviceName) {
      parentMap.set(makeSpanKey(span.traceId, span.spanId), span);
    }
  }

  const interactions = [];
  for (const span of boundedSpans) {
    if (span.serviceName !== filters.target || !span.parentSpanId) {
      continue;
    }

    const parent = parentMap.get(makeSpanKey(span.traceId, span.parentSpanId));
    if (parent && parent.serviceName === filters.source) {
      interactions.push(span);
    }
  }

  if (interactions.length === 0) {
    throw new AppError(
      404,
      "DEPENDENCY_NOT_FOUND",
      `No dependency observed from '${filters.source}' to '${filters.target}' in this time range`
    );
  }

  interactions.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());

  const durations = interactions
    .map((s) => s.durationMs)
    .filter((d) => typeof d === "number" && Number.isFinite(d));
  const requestCount = interactions.length;
  const failedRequests = interactions.filter((s) => s.statusCode >= 500).length;
  const successfulRequests = interactions.filter(
    (s) => s.statusCode >= 200 && s.statusCode < 400
  ).length;
  const errorRate = roundMetric((failedRequests / requestCount) * 100);
  const averageLatencyMs =
    durations.length > 0
      ? roundMetric(durations.reduce((sum, d) => sum + d, 0) / durations.length)
      : 0;
  const p95LatencyMs = calculatePercentile(durations, 95);

  const bucketCounts = { "2xx": 0, "3xx": 0, "4xx": 0, "5xx": 0 };
  for (const s of interactions) {
    if (s.statusCode >= 500) bucketCounts["5xx"] += 1;
    else if (s.statusCode >= 400) bucketCounts["4xx"] += 1;
    else if (s.statusCode >= 300) bucketCounts["3xx"] += 1;
    else if (s.statusCode >= 200) bucketCounts["2xx"] += 1;
  }

  const page = filters.page || 1;
  const limit = filters.limit || DEPENDENCY_QUERY_LIMITS.DEFAULT_INTERACTION_LIMIT;
  const skip = (page - 1) * limit;
  const pagedInteractions = interactions.slice(skip, skip + limit).map((s) => ({
    eventId: s.eventId,
    requestId: s.requestId,
    traceId: s.traceId,
    spanId: s.spanId,
    parentSpanId: s.parentSpanId,
    method: s.method,
    route: s.route,
    statusCode: s.statusCode,
    durationMs: s.durationMs,
    outcome: s.outcome,
    startedAt: s.startedAt
  }));

  const relatedTraceIds = Array.from(new Set(interactions.map((s) => s.traceId))).slice(0, 15);

  return {
    source: filters.source,
    target: filters.target,
    requestCount,
    successfulRequests,
    failedRequests,
    errorRate,
    averageLatencyMs,
    p95LatencyMs,
    latencyLabel: "Downstream processing latency",
    healthStatus: classifyServiceHealth({ requestCount, errorRate, p95LatencyMs }),
    statusDistribution: Object.entries(bucketCounts).map(([bucket, count]) => ({ bucket, count })),
    recentInteractions: pagedInteractions,
    pagination: {
      page,
      limit,
      totalItems: requestCount,
      totalPages: Math.ceil(requestCount / limit)
    },
    relatedTraceIds,
    metadata: {
      from: window.from.toISOString(),
      to: window.to.toISOString(),
      generatedAt: new Date().toISOString()
    }
  };
}
