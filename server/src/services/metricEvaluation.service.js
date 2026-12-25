import { RequestEvent } from "../models/RequestEvent.js";
import { calculatePercentile, roundMetric, floorToBucketMs } from "../utils/metrics.js";
import { ALERT_LIMITS } from "../config/alertDefaults.js";

/**
 * Build a strictly project-scoped MongoDB match filter for an alert rule.
 */
export function buildRuleEventMatch(rule, { from, to }) {
  const match = {
    projectId: rule.projectId,
    startedAt: { $gte: from, $lte: to }
  };

  if (rule.scope === "service" || rule.scope === "endpoint") {
    if (rule.serviceName) {
      match.serviceName = rule.serviceName;
    }
  }

  if (rule.scope === "endpoint") {
    if (rule.method) {
      match.method = rule.method;
    }
    if (rule.route) {
      match.route = rule.route;
    }
  }

  return match;
}

/**
 * Calculate the configured monitoring metric over `[from, to]`.
 * Server errors strictly count HTTP 5xx responses (4xx client errors are excluded).
 * P95 latency uses nearest-rank over a bounded sample of up to 10,000 recent events.
 */
export async function calculateMetric(rule, { from, to }) {
  const match = buildRuleEventMatch(rule, { from, to });

  const [aggRows, traceIds] = await Promise.all([
    RequestEvent.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          totalRequests: { $sum: 1 },
          serverErrors: { $sum: { $cond: [{ $gte: ["$statusCode", 500] }, 1, 0] } },
          avgLatencyMs: { $avg: "$durationMs" }
        }
      }
    ]),
    RequestEvent.find(
      rule.metric.includes("error") ? { ...match, statusCode: { $gte: 500 } } : match
    )
      .sort({ startedAt: -1 })
      .limit(ALERT_LIMITS.MAX_RELATED_TRACES)
      .select({ _id: 0, traceId: 1 })
      .lean()
  ]);

  const stats = aggRows[0] || {
    totalRequests: 0,
    serverErrors: 0,
    avgLatencyMs: 0
  };

  const sampleCount = stats.totalRequests;
  let value = null;
  let sampled = false;

  if (sampleCount > 0) {
    switch (rule.metric) {
      case "request_count":
        value = sampleCount;
        break;
      case "server_error_count":
        value = stats.serverErrors;
        break;
      case "server_error_rate":
        value = roundMetric((stats.serverErrors / sampleCount) * 100);
        break;
      case "avg_latency":
        value = roundMetric(stats.avgLatencyMs);
        break;
      case "p95_latency": {
        const docs = await RequestEvent.find(match)
          .sort({ startedAt: -1 })
          .limit(ALERT_LIMITS.MAX_METRIC_SAMPLE)
          .select({ _id: 0, durationMs: 1 })
          .lean();
        sampled = sampleCount > ALERT_LIMITS.MAX_METRIC_SAMPLE;
        value = calculatePercentile(
          docs.map((d) => d.durationMs),
          95
        );
        break;
      }
      default:
        value = null;
    }
  }

  const relatedTraceIds = Array.from(new Set(traceIds.map((t) => t.traceId))).slice(
    0,
    ALERT_LIMITS.MAX_RELATED_TRACES
  );

  return {
    value,
    sampleCount,
    serverErrors: stats.serverErrors,
    sampled,
    relatedTraceIds,
    from,
    to
  };
}

/**
 * Reconstruct a bounded metric history series from retained RequestEvent records
 * for rendering incident threshold charts in the UI.
 */
export async function buildMetricHistory(incident, { from, to, bucketCount = 24 } = {}) {
  const startMs = from.getTime();
  const endMs = to.getTime();
  const spanMs = Math.max(60 * 1000, endMs - startMs);
  const bucketMs = Math.max(15 * 1000, Math.ceil(spanMs / bucketCount));

  const match = buildRuleEventMatch(incident, { from, to });
  const events = await RequestEvent.find(match)
    .sort({ startedAt: -1 })
    .limit(ALERT_LIMITS.MAX_METRIC_SAMPLE)
    .select({ _id: 0, startedAt: 1, durationMs: 1, statusCode: 1 })
    .lean();

  const buckets = new Map();
  for (let ts = floorToBucketMs(startMs, bucketMs); ts <= endMs; ts += bucketMs) {
    buckets.set(ts, { count: 0, serverErrors: 0, durations: [] });
  }

  for (const evt of events) {
    const key = floorToBucketMs(new Date(evt.startedAt).getTime(), bucketMs);
    if (!buckets.has(key)) {
      buckets.set(key, { count: 0, serverErrors: 0, durations: [] });
    }
    const bucket = buckets.get(key);
    bucket.count += 1;
    if (evt.statusCode >= 500) bucket.serverErrors += 1;
    if (typeof evt.durationMs === "number" && Number.isFinite(evt.durationMs)) {
      bucket.durations.push(evt.durationMs);
    }
  }

  return Array.from(buckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([ts, bucket]) => {
      let value = null;
      if (bucket.count > 0) {
        if (incident.metric === "request_count") value = bucket.count;
        else if (incident.metric === "server_error_count") value = bucket.serverErrors;
        else if (incident.metric === "server_error_rate")
          value = roundMetric((bucket.serverErrors / bucket.count) * 100);
        else if (incident.metric === "avg_latency") {
          const sum = bucket.durations.reduce((s, v) => s + v, 0);
          value = bucket.durations.length > 0 ? roundMetric(sum / bucket.durations.length) : 0;
        } else if (incident.metric === "p95_latency") {
          value = calculatePercentile(bucket.durations, 95);
        }
      }

      return {
        timestamp: new Date(ts).toISOString(),
        value,
        sampleCount: bucket.count
      };
    });
}
