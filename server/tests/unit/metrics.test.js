import { describe, it, expect } from "vitest";
import {
  roundMetric,
  calculatePercentile,
  getTimeRangeBounds,
  buildEmptyBuckets,
  escapeRegex
} from "../../src/utils/metrics.js";

describe("metrics utilities", () => {
  it("rounds numbers safely and handles non-finite inputs", () => {
    expect(roundMetric(12.3456)).toBe(12.35);
    expect(roundMetric(NaN)).toBe(0);
    expect(roundMetric(Infinity)).toBe(0);
    expect(roundMetric(null)).toBe(0);
  });

  it("calculates nearest-rank percentile accurately without mutating input", () => {
    const sample = [500, 10, 20, 30, 40, 50, 60, 70, 80, 90];
    const snapshot = [...sample];

    expect(calculatePercentile(sample, 95)).toBe(500);
    expect(calculatePercentile(sample, 50)).toBe(50);
    expect(sample).toEqual(snapshot);
    expect(calculatePercentile([], 95)).toBe(0);
    expect(calculatePercentile([42], 95)).toBe(42);
  });

  it("computes bounded time windows and bucket sizes for supported ranges", () => {
    const now = new Date("2026-12-25T12:00:00.000Z");

    const r15 = getTimeRangeBounds("15m", now);
    expect(r15.to.getTime() - r15.from.getTime()).toBe(15 * 60 * 1000);
    expect(r15.bucketMs).toBe(60 * 1000);

    const r7d = getTimeRangeBounds("7d", now);
    expect(r7d.to.getTime() - r7d.from.getTime()).toBe(7 * 24 * 60 * 60 * 1000);
    expect(r7d.bucketMs).toBe(6 * 60 * 60 * 1000);
  });

  it("builds contiguous zero-filled buckets", () => {
    const from = new Date("2026-12-25T12:00:00.000Z");
    const to = new Date("2026-12-25T12:03:00.000Z");
    const buckets = buildEmptyBuckets(from, to, 60 * 1000);

    expect(buckets).toHaveLength(4);
    expect(buckets.every((b) => b.requestCount === 0 && b.errorCount === 0)).toBe(true);
  });

  it("escapes regex metacharacters to prevent ReDoS or operator abuse", () => {
    expect(escapeRegex("/api/users/(.*)?[id]+")).toBe("/api/users/\\(\\.\\*\\)\\?\\[id\\]\\+");
  });
});
