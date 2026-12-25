import { describe, it, expect } from "vitest";
import { computeBarPosition, buildTimelineTicks, filterVisibleSpans } from "../src/utils/trace.js";

describe("trace waterfall helpers", () => {
  it("computes accurate relative bar percentages and handles zero-duration spans", () => {
    expect(computeBarPosition(0, 500, 1000)).toEqual({ leftPct: 0, widthPct: 50 });
    expect(computeBarPosition(250, 500, 1000)).toEqual({ leftPct: 25, widthPct: 50 });

    const zero = computeBarPosition(100, 0, 1000);
    expect(zero.leftPct).toBe(10);
    expect(zero.widthPct).toBeGreaterThan(0);
  });

  it("builds 5 millisecond ticks from 0 to total duration", () => {
    expect(buildTimelineTicks(1000)).toEqual([
      { pct: 0, label: "0 ms" },
      { pct: 25, label: "250 ms" },
      { pct: 50, label: "500 ms" },
      { pct: 75, label: "750 ms" },
      { pct: 100, label: "1000 ms" }
    ]);
  });

  it("hides descendants of collapsed spans and handles cycles safely", () => {
    const spans = [
      { spanId: "s1", parentSpanId: null },
      { spanId: "s2", parentSpanId: "s1" },
      { spanId: "s3", parentSpanId: "s2" }
    ];

    expect(filterVisibleSpans(spans, new Set(["s2"])).map((s) => s.spanId)).toEqual(["s1", "s2"]);
    expect(filterVisibleSpans(spans, new Set(["s1"])).map((s) => s.spanId)).toEqual(["s1"]);
    expect(filterVisibleSpans(spans, new Set()).map((s) => s.spanId)).toEqual(["s1", "s2", "s3"]);
  });
});
