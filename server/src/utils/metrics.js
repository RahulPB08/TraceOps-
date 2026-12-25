const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export const RANGE_CONFIG = {
  "15m": { windowMs: 15 * MINUTE_MS, bucketMs: MINUTE_MS },
  "1h": { windowMs: HOUR_MS, bucketMs: 5 * MINUTE_MS },
  "24h": { windowMs: DAY_MS, bucketMs: HOUR_MS },
  "7d": { windowMs: 7 * DAY_MS, bucketMs: 6 * HOUR_MS }
};

export function roundMetric(value, decimals = 2) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 0;
  }
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

// Nearest-rank percentile over a numeric array (sorted internally without mutating input).
export function calculatePercentile(values, percentile) {
  if (!Array.isArray(values) || values.length === 0) {
    return 0;
  }

  const sorted = [...values].filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (sorted.length === 0) {
    return 0;
  }

  const rank = Math.ceil((percentile / 100) * sorted.length);
  const index = Math.min(sorted.length - 1, Math.max(0, rank - 1));
  return roundMetric(sorted[index]);
}

export function getTimeRangeBounds(range = "24h", now = new Date()) {
  const config = RANGE_CONFIG[range] || RANGE_CONFIG["24h"];
  const to = new Date(now.getTime());
  const from = new Date(now.getTime() - config.windowMs);
  return {
    range: RANGE_CONFIG[range] ? range : "24h",
    from,
    to,
    bucketMs: config.bucketMs
  };
}

export function floorToBucketMs(timestampMs, bucketMs) {
  return Math.floor(timestampMs / bucketMs) * bucketMs;
}

export function buildEmptyBuckets(from, to, bucketMs) {
  const start = floorToBucketMs(from.getTime(), bucketMs);
  const end = floorToBucketMs(to.getTime(), bucketMs);
  const buckets = [];

  for (let ts = start; ts <= end; ts += bucketMs) {
    buckets.push({
      timestamp: new Date(ts).toISOString(),
      requestCount: 0,
      avgLatencyMs: 0,
      errorCount: 0,
      clientErrorCount: 0
    });
  }

  return buckets;
}

export function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
