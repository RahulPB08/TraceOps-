import { RequestEvent } from "../models/RequestEvent.js";
import { AppError } from "../utils/AppError.js";
import { getTimeRangeBounds, roundMetric, escapeRegex } from "../utils/metrics.js";

const MAX_TRACE_SPANS = 500;
const MAX_TREE_DEPTH = 16;

function compareSpans(a, b) {
  const startDiff = new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime();
  if (startDiff !== 0) return startDiff;

  const serviceDiff = (a.serviceName || "").localeCompare(b.serviceName || "");
  if (serviceDiff !== 0) return serviceDiff;

  return (a.spanId || "").localeCompare(b.spanId || "");
}

function summarizeSpanRef(span) {
  if (!span) return null;
  return {
    spanId: span.spanId,
    requestId: span.requestId,
    serviceName: span.serviceName,
    method: span.method,
    route: span.route,
    statusCode: span.statusCode,
    durationMs: span.durationMs
  };
}

/**
 * Pure map-based trace reconstruction supporting out-of-order arrivals,
 * parallel/sequential children, missing parents, multiple roots, and cycles.
 */
export function reconstructTrace(rawSpans, traceId) {
  // Deduplicate by spanId defensively in case duplicate spans exist.
  const spanMap = new Map();
  for (const raw of rawSpans) {
    if (!spanMap.has(raw.spanId)) {
      spanMap.set(raw.spanId, { ...raw });
    }
  }

  const uniqueSpans = Array.from(spanMap.values()).sort(compareSpans);
  if (uniqueSpans.length === 0) {
    return null;
  }

  const earliestStartMs = Math.min(...uniqueSpans.map((s) => new Date(s.startedAt).getTime()));
  const latestEndMs = Math.max(...uniqueSpans.map((s) => new Date(s.completedAt).getTime()));
  const totalDurationMs = Math.max(0, roundMetric(latestEndMs - earliestStartMs));

  const childrenMap = new Map();
  const rootCandidates = [];
  const missingParents = [];

  for (const span of uniqueSpans) {
    const parentId = span.parentSpanId || null;
    if (!parentId) {
      rootCandidates.push(span);
    } else if (spanMap.has(parentId) && parentId !== span.spanId) {
      if (!childrenMap.has(parentId)) {
        childrenMap.set(parentId, []);
      }
      childrenMap.get(parentId).push(span);
    } else {
      rootCandidates.push(span);
      missingParents.push({
        spanId: span.spanId,
        missingParentSpanId: parentId,
        serviceName: span.serviceName
      });
    }
  }

  for (const list of childrenMap.values()) {
    list.sort(compareSpans);
  }
  rootCandidates.sort(compareSpans);

  const flattenedSpans = [];
  const visited = new Set();
  const visiting = new Set();
  let hasCycles = false;

  function traverse(span, depth) {
    if (visited.has(span.spanId)) {
      return;
    }
    if (visiting.has(span.spanId)) {
      hasCycles = true;
      return;
    }

    visiting.add(span.spanId);
    visited.add(span.spanId);

    const children = (childrenMap.get(span.spanId) || []).filter((child) => {
      if (visiting.has(child.spanId)) {
        hasCycles = true;
        return false;
      }
      return true;
    });

    const isUnresolved = Boolean(
      span.parentSpanId && (!spanMap.has(span.parentSpanId) || span.parentSpanId === span.spanId)
    );
    if (span.parentSpanId === span.spanId) {
      hasCycles = true;
    }

    flattenedSpans.push({
      ...span,
      traceFlags: span.traceFlags || "01",
      offsetMs: Math.max(0, roundMetric(new Date(span.startedAt).getTime() - earliestStartMs)),
      depth: Math.min(depth, MAX_TREE_DEPTH),
      childrenCount: children.length,
      unresolvedParent: isUnresolved
    });

    for (const child of children) {
      traverse(child, depth + 1);
    }

    visiting.delete(span.spanId);
  }

  for (const root of rootCandidates) {
    traverse(root, 0);
  }

  // Any remaining unvisited spans belong to disconnected pure cycles (A -> B -> A).
  for (const span of uniqueSpans) {
    if (!visited.has(span.spanId)) {
      hasCycles = true;
      traverse(span, 0);
    }
  }

  const services = Array.from(new Set(uniqueSpans.map((s) => s.serviceName))).sort();
  const failedSpanCount = uniqueSpans.filter((s) => s.statusCode >= 500).length;
  const abortedSpanCount = uniqueSpans.filter((s) => s.outcome === "aborted").length;

  const naturalRoot = uniqueSpans.find((s) => !s.parentSpanId) || null;
  const slowestSpan = uniqueSpans.reduce((max, span) =>
    span.durationMs > max.durationMs ? span : max
  );

  let outcome = "ok";
  if (failedSpanCount > 0) outcome = "error";
  else if (abortedSpanCount > 0) outcome = "aborted";
  else if (missingParents.length > 0) outcome = "incomplete";

  return {
    traceId,
    spanCount: flattenedSpans.length,
    serviceCount: services.length,
    services,
    failedSpanCount,
    abortedSpanCount,
    totalDurationMs,
    startedAt: new Date(earliestStartMs).toISOString(),
    completedAt: new Date(latestEndMs).toISOString(),
    outcome,
    rootSpan: summarizeSpanRef(naturalRoot || rootCandidates[0]),
    slowestSpan: summarizeSpanRef(slowestSpan),
    missingParents,
    hasCycles,
    spans: flattenedSpans
  };
}

export async function getTraceById(projectId, traceId) {
  const spans = await RequestEvent.find({ projectId, traceId })
    .sort({ startedAt: 1 })
    .limit(MAX_TRACE_SPANS)
    .select({
      _id: 0,
      eventId: 1,
      requestId: 1,
      traceId: 1,
      spanId: 1,
      parentSpanId: 1,
      traceFlags: 1,
      serviceName: 1,
      method: 1,
      route: 1,
      statusCode: 1,
      durationMs: 1,
      isError: 1,
      outcome: 1,
      startedAt: 1,
      completedAt: 1
    })
    .lean();

  if (spans.length === 0) {
    throw new AppError(404, "TRACE_NOT_FOUND", "Trace not found");
  }

  return reconstructTrace(spans, traceId);
}

export async function listTraces(projectId, filters) {
  const bounds = getTimeRangeBounds(filters.range);
  const preMatch = {
    projectId,
    startedAt: { $gte: bounds.from, $lte: bounds.to }
  };

  if (filters.search) {
    preMatch.traceId = { $regex: escapeRegex(filters.search), $options: "i" };
  }

  const postMatch = {};
  if (filters.service) {
    postMatch.services = filters.service;
  }
  if (filters.failed === true) {
    postMatch.failedSpanCount = { $gt: 0 };
  } else if (filters.failed === false) {
    postMatch.failedSpanCount = 0;
  }
  if (typeof filters.minDurationMs === "number") {
    postMatch.totalDurationMs = { $gte: filters.minDurationMs };
  }

  const sortDirection = filters.order === "asc" ? 1 : -1;
  const sortObj = { [filters.sortBy]: sortDirection, traceId: 1 };
  const skip = (filters.page - 1) * filters.limit;

  const pipeline = [
    { $match: preMatch },
    { $sort: { startedAt: 1 } },
    {
      $group: {
        _id: "$traceId",
        startedAt: { $min: "$startedAt" },
        completedAt: { $max: "$completedAt" },
        spanCount: { $sum: 1 },
        services: { $addToSet: "$serviceName" },
        failedSpanCount: { $sum: { $cond: [{ $gte: ["$statusCode", 500] }, 1, 0] } },
        abortedSpanCount: { $sum: { $cond: [{ $eq: ["$outcome", "aborted"] }, 1, 0] } },
        firstSpan: {
          $first: {
            serviceName: "$serviceName",
            method: "$method",
            route: "$route",
            statusCode: "$statusCode",
            parentSpanId: "$parentSpanId"
          }
        },
        rootCandidates: {
          $push: {
            $cond: [
              { $or: [{ $eq: ["$parentSpanId", null] }, { $eq: ["$parentSpanId", ""] }] },
              {
                serviceName: "$serviceName",
                method: "$method",
                route: "$route",
                statusCode: "$statusCode"
              },
              "$$REMOVE"
            ]
          }
        }
      }
    },
    {
      $project: {
        _id: 0,
        traceId: "$_id",
        startedAt: 1,
        completedAt: 1,
        totalDurationMs: {
          $max: [0, { $subtract: [{ $toLong: "$completedAt" }, { $toLong: "$startedAt" }] }]
        },
        spanCount: 1,
        services: 1,
        serviceCount: { $size: "$services" },
        failedSpanCount: 1,
        abortedSpanCount: 1,
        rootOperation: {
          $ifNull: [{ $arrayElemAt: ["$rootCandidates", 0] }, "$firstSpan"]
        }
      }
    }
  ];

  if (Object.keys(postMatch).length > 0) {
    pipeline.push({ $match: postMatch });
  }

  pipeline.push({
    $facet: {
      items: [{ $sort: sortObj }, { $skip: skip }, { $limit: filters.limit }],
      meta: [{ $count: "totalItems" }]
    }
  });

  const [result] = await RequestEvent.aggregate(pipeline);
  const rawItems = result?.items || [];
  const totalItems = result?.meta?.[0]?.totalItems || 0;

  const items = rawItems.map((item) => ({
    traceId: item.traceId,
    startedAt: item.startedAt,
    completedAt: item.completedAt,
    totalDurationMs: roundMetric(item.totalDurationMs),
    spanCount: item.spanCount,
    serviceCount: item.serviceCount,
    services: [...item.services].sort(),
    failedSpanCount: item.failedSpanCount,
    hasError: item.failedSpanCount > 0,
    outcome: item.failedSpanCount > 0 ? "error" : item.abortedSpanCount > 0 ? "aborted" : "ok",
    rootService: item.rootOperation?.serviceName || null,
    rootMethod: item.rootOperation?.method || null,
    rootRoute: item.rootOperation?.route || null,
    rootStatusCode: item.rootOperation?.statusCode ?? null
  }));

  return {
    range: bounds.range,
    from: bounds.from.toISOString(),
    to: bounds.to.toISOString(),
    items,
    pagination: {
      page: filters.page,
      limit: filters.limit,
      totalItems,
      totalPages: Math.ceil(totalItems / filters.limit)
    }
  };
}
