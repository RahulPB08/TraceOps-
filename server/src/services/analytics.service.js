import { RequestEvent } from "../models/RequestEvent.js";
import { AppError } from "../utils/AppError.js";
import {
  roundMetric,
  calculatePercentile,
  getTimeRangeBounds,
  floorToBucketMs,
  buildEmptyBuckets,
  escapeRegex
} from "../utils/metrics.js";

// Bound duration sampling so P95 calculation stays safe in memory on free-tier MongoDB Atlas.
const MAX_PERCENTILE_SAMPLE = 10000;
const MAX_TRACE_SPANS = 500;

function buildStatusCondition(statusFilter) {
  if (!statusFilter) {
    return null;
  }

  if (statusFilter.endsWith("xx")) {
    const hundreds = Number(statusFilter[0]) * 100;
    return { $gte: hundreds, $lt: hundreds + 100 };
  }

  return Number(statusFilter);
}

function buildBaseMatch(projectId, filters, { from, to }) {
  const match = {
    projectId,
    startedAt: { $gte: from, $lte: to }
  };

  if (filters.service) {
    match.serviceName = filters.service;
  }
  if (filters.method) {
    match.method = filters.method;
  }

  const statusCond = buildStatusCondition(filters.status);
  if (statusCond !== null) {
    match.statusCode = statusCond;
  }

  return match;
}

export async function getOverviewMetrics(projectId, filters) {
  const bounds = getTimeRangeBounds(filters.range);
  const match = buildBaseMatch(projectId, filters, bounds);

  const [summaryDocs, sampleDocs, services] = await Promise.all([
    RequestEvent.aggregate([
      { $match: match },
      {
        $facet: {
          totals: [
            {
              $group: {
                _id: null,
                totalRequests: { $sum: 1 },
                avgLatencyMs: { $avg: "$durationMs" },
                successfulRequests: {
                  $sum: {
                    $cond: [
                      { $and: [{ $gte: ["$statusCode", 200] }, { $lt: ["$statusCode", 400] }] },
                      1,
                      0
                    ]
                  }
                },
                clientErrors: {
                  $sum: {
                    $cond: [
                      { $and: [{ $gte: ["$statusCode", 400] }, { $lt: ["$statusCode", 500] }] },
                      1,
                      0
                    ]
                  }
                },
                serverErrors: {
                  $sum: { $cond: [{ $gte: ["$statusCode", 500] }, 1, 0] }
                },
                abortedRequests: {
                  $sum: { $cond: [{ $eq: ["$outcome", "aborted"] }, 1, 0] }
                }
              }
            }
          ],
          activeEndpoints: [
            { $group: { _id: { method: "$method", route: "$route" } } },
            { $count: "count" }
          ],
          statusDistribution: [
            {
              $group: {
                _id: {
                  $switch: {
                    branches: [
                      {
                        case: {
                          $and: [{ $gte: ["$statusCode", 200] }, { $lt: ["$statusCode", 300] }]
                        },
                        then: "2xx"
                      },
                      {
                        case: {
                          $and: [{ $gte: ["$statusCode", 300] }, { $lt: ["$statusCode", 400] }]
                        },
                        then: "3xx"
                      },
                      {
                        case: {
                          $and: [{ $gte: ["$statusCode", 400] }, { $lt: ["$statusCode", 500] }]
                        },
                        then: "4xx"
                      },
                      { case: { $gte: ["$statusCode", 500] }, then: "5xx" }
                    ],
                    default: "other"
                  }
                },
                count: { $sum: 1 }
              }
            }
          ]
        }
      }
    ]),
    RequestEvent.find(match)
      .sort({ startedAt: -1 })
      .limit(MAX_PERCENTILE_SAMPLE)
      .select({ durationMs: 1, _id: 0 })
      .lean(),
    RequestEvent.distinct("serviceName", { projectId })
  ]);

  const facet = summaryDocs[0] || { totals: [], activeEndpoints: [], statusDistribution: [] };
  const totals = facet.totals[0] || {
    totalRequests: 0,
    avgLatencyMs: 0,
    successfulRequests: 0,
    clientErrors: 0,
    serverErrors: 0,
    abortedRequests: 0
  };

  const p95LatencyMs = calculatePercentile(
    sampleDocs.map((doc) => doc.durationMs),
    95
  );
  const totalRequests = totals.totalRequests;
  const serverErrorRate =
    totalRequests > 0 ? roundMetric((totals.serverErrors / totalRequests) * 100) : 0;

  const distributionMap = new Map(
    facet.statusDistribution.map((entry) => [entry._id, entry.count])
  );
  const statusDistribution = ["2xx", "3xx", "4xx", "5xx"].map((bucket) => ({
    bucket,
    count: distributionMap.get(bucket) || 0
  }));

  return {
    range: bounds.range,
    from: bounds.from.toISOString(),
    to: bounds.to.toISOString(),
    metrics: {
      totalRequests,
      avgLatencyMs: roundMetric(totals.avgLatencyMs),
      p95LatencyMs,
      successfulRequests: totals.successfulRequests,
      clientErrors: totals.clientErrors,
      serverErrors: totals.serverErrors,
      abortedRequests: totals.abortedRequests,
      serverErrorRate,
      activeEndpoints: facet.activeEndpoints[0]?.count || 0
    },
    statusDistribution,
    services: services.sort()
  };
}

export async function getTimeseriesMetrics(projectId, filters) {
  const bounds = getTimeRangeBounds(filters.range);
  const match = buildBaseMatch(projectId, filters, bounds);

  const rawBuckets = await RequestEvent.aggregate([
    { $match: match },
    {
      $project: {
        bucketMs: {
          $subtract: [
            { $toLong: "$startedAt" },
            { $mod: [{ $toLong: "$startedAt" }, bounds.bucketMs] }
          ]
        },
        durationMs: 1,
        statusCode: 1
      }
    },
    {
      $group: {
        _id: "$bucketMs",
        requestCount: { $sum: 1 },
        avgLatencyMs: { $avg: "$durationMs" },
        errorCount: { $sum: { $cond: [{ $gte: ["$statusCode", 500] }, 1, 0] } },
        clientErrorCount: {
          $sum: {
            $cond: [{ $and: [{ $gte: ["$statusCode", 400] }, { $lt: ["$statusCode", 500] }] }, 1, 0]
          }
        }
      }
    },
    { $sort: { _id: 1 } }
  ]);

  const bucketMap = new Map(
    rawBuckets.map((entry) => [
      floorToBucketMs(entry._id, bounds.bucketMs),
      {
        requestCount: entry.requestCount,
        avgLatencyMs: roundMetric(entry.avgLatencyMs),
        errorCount: entry.errorCount,
        clientErrorCount: entry.clientErrorCount
      }
    ])
  );

  const points = buildEmptyBuckets(bounds.from, bounds.to, bounds.bucketMs).map((emptyBucket) => {
    const key = new Date(emptyBucket.timestamp).getTime();
    const hit = bucketMap.get(key);
    return hit ? { timestamp: emptyBucket.timestamp, ...hit } : emptyBucket;
  });

  return {
    range: bounds.range,
    from: bounds.from.toISOString(),
    to: bounds.to.toISOString(),
    bucketMs: bounds.bucketMs,
    points
  };
}

export async function getEndpointAnalytics(projectId, filters) {
  const bounds = getTimeRangeBounds(filters.range);
  const match = buildBaseMatch(projectId, filters, bounds);

  const rows = await RequestEvent.aggregate([
    { $match: match },
    {
      $group: {
        _id: { method: "$method", route: "$route" },
        totalRequests: { $sum: 1 },
        avgLatencyMs: { $avg: "$durationMs" },
        durations: { $push: "$durationMs" },
        serverErrors: { $sum: { $cond: [{ $gte: ["$statusCode", 500] }, 1, 0] } },
        clientErrors: {
          $sum: {
            $cond: [{ $and: [{ $gte: ["$statusCode", 400] }, { $lt: ["$statusCode", 500] }] }, 1, 0]
          }
        },
        lastSeenAt: { $max: "$startedAt" },
        services: { $addToSet: "$serviceName" }
      }
    }
  ]);

  const mapped = rows.map((row) => {
    const serverErrorRate =
      row.totalRequests > 0 ? roundMetric((row.serverErrors / row.totalRequests) * 100) : 0;

    return {
      method: row._id.method,
      route: row._id.route,
      totalRequests: row.totalRequests,
      avgLatencyMs: roundMetric(row.avgLatencyMs),
      p95LatencyMs: calculatePercentile(row.durations.slice(0, MAX_PERCENTILE_SAMPLE), 95),
      serverErrors: row.serverErrors,
      clientErrors: row.clientErrors,
      serverErrorRate,
      lastSeenAt: row.lastSeenAt,
      services: row.services.sort()
    };
  });

  const direction = filters.order === "asc" ? 1 : -1;
  mapped.sort((a, b) => {
    const aVal =
      filters.sortBy === "lastSeenAt" ? new Date(a.lastSeenAt).getTime() : a[filters.sortBy];
    const bVal =
      filters.sortBy === "lastSeenAt" ? new Date(b.lastSeenAt).getTime() : b[filters.sortBy];
    if (aVal === bVal) return 0;
    return aVal > bVal ? direction : -direction;
  });

  return {
    range: bounds.range,
    from: bounds.from.toISOString(),
    to: bounds.to.toISOString(),
    endpoints: mapped.slice(0, filters.limit)
  };
}

export async function getErrorGroups(projectId, filters) {
  const bounds = getTimeRangeBounds(filters.range);
  const baseMatch = buildBaseMatch(
    projectId,
    { service: filters.service, method: filters.method },
    bounds
  );
  const errorMatch = { ...baseMatch, statusCode: { $gte: 500 } };

  const [errorRows, volumeRows] = await Promise.all([
    RequestEvent.aggregate([
      { $match: errorMatch },
      { $sort: { startedAt: -1 } },
      {
        $group: {
          _id: {
            serviceName: "$serviceName",
            method: "$method",
            route: "$route",
            statusCode: "$statusCode"
          },
          frequency: { $sum: 1 },
          firstSeenAt: { $min: "$startedAt" },
          lastSeenAt: { $max: "$startedAt" },
          sampleRequestIds: { $push: "$requestId" }
        }
      },
      { $sort: { frequency: -1, lastSeenAt: -1 } },
      { $limit: filters.limit }
    ]),
    RequestEvent.aggregate([
      { $match: baseMatch },
      {
        $group: {
          _id: { serviceName: "$serviceName", method: "$method", route: "$route" },
          totalRequests: { $sum: 1 }
        }
      }
    ])
  ]);

  const volumeMap = new Map(
    volumeRows.map((row) => [
      `${row._id.serviceName}::${row._id.method}::${row._id.route}`,
      row.totalRequests
    ])
  );

  const errors = errorRows.map((row) => {
    const key = `${row._id.serviceName}::${row._id.method}::${row._id.route}`;
    const totalRequests = volumeMap.get(key) || row.frequency;

    return {
      serviceName: row._id.serviceName,
      method: row._id.method,
      route: row._id.route,
      statusCode: row._id.statusCode,
      frequency: row.frequency,
      totalRequests,
      errorRate: roundMetric((row.frequency / totalRequests) * 100),
      firstSeenAt: row.firstSeenAt,
      lastSeenAt: row.lastSeenAt,
      sampleRequestIds: row.sampleRequestIds.slice(0, 5)
    };
  });

  return {
    range: bounds.range,
    from: bounds.from.toISOString(),
    to: bounds.to.toISOString(),
    errors
  };
}

export async function listRequests(projectId, filters) {
  const bounds = getTimeRangeBounds(filters.range);
  const match = buildBaseMatch(projectId, filters, bounds);

  if (filters.search) {
    match.route = { $regex: escapeRegex(filters.search), $options: "i" };
  }

  const sortDirection = filters.order === "asc" ? 1 : -1;
  const sortObj = { [filters.sortBy]: sortDirection, _id: sortDirection };
  const skip = (filters.page - 1) * filters.limit;

  const [items, totalItems] = await Promise.all([
    RequestEvent.find(match)
      .sort(sortObj)
      .skip(skip)
      .limit(filters.limit)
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
        isError: 1,
        outcome: 1,
        startedAt: 1,
        completedAt: 1
      })
      .lean(),
    RequestEvent.countDocuments(match)
  ]);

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

export async function getRequestById(projectId, requestId) {
  const event = await RequestEvent.findOne({ projectId, requestId })
    .sort({ startedAt: -1 })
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
      isError: 1,
      outcome: 1,
      startedAt: 1,
      completedAt: 1,
      receivedAt: 1
    })
    .lean();

  if (!event) {
    throw new AppError(404, "REQUEST_NOT_FOUND", "Request event not found");
  }

  const spanCount = await RequestEvent.countDocuments({ projectId, traceId: event.traceId });
  return { request: event, spanCount };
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

  const earliestStartMs = Math.min(...spans.map((s) => new Date(s.startedAt).getTime()));
  const latestEndMs = Math.max(...spans.map((s) => new Date(s.completedAt).getTime()));

  const enrichedSpans = spans.map((span) => ({
    ...span,
    offsetMs: Math.max(0, new Date(span.startedAt).getTime() - earliestStartMs)
  }));

  return {
    traceId,
    spanCount: enrichedSpans.length,
    totalDurationMs: Math.max(0, latestEndMs - earliestStartMs),
    startedAt: new Date(earliestStartMs).toISOString(),
    completedAt: new Date(latestEndMs).toISOString(),
    spans: enrichedSpans
  };
}
