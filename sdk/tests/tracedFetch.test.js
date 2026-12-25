import { describe, it, expect, vi } from "vitest";
import {
  createTracedFetch,
  runWithTraceContext,
  parseTraceparent,
  formatTraceparent,
  isValidTraceId,
  isValidSpanId,
  generateTraceId,
  generateSpanId,
  getTraceContext
} from "../src/context.js";

describe("trace ID & W3C traceparent validation", () => {
  it("generates cryptographically random 32-hex traceIds and 16-hex spanIds", () => {
    const t1 = generateTraceId();
    const t2 = generateTraceId();
    const s1 = generateSpanId();
    const s2 = generateSpanId();

    expect(isValidTraceId(t1)).toBe(true);
    expect(isValidSpanId(s1)).toBe(true);
    expect(t1).not.toBe(t2);
    expect(s1).not.toBe(s2);
    expect(isValidTraceId("0".repeat(32))).toBe(false);
    expect(isValidSpanId("0".repeat(16))).toBe(false);
    expect(isValidTraceId("xyz")).toBe(false);
    expect(isValidSpanId("1234")).toBe(false);
  });

  it("validates W3C traceparent format, rejects wrong version or zero IDs, and preserves flags", () => {
    const header = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-00";
    expect(parseTraceparent(header)).toEqual({
      traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
      parentSpanId: "00f067aa0ba902b7",
      flags: "00"
    });

    expect(parseTraceparent("01-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01")).toBeNull();
    expect(parseTraceparent(`00-${"0".repeat(32)}-00f067aa0ba902b7-01`)).toBeNull();
    expect(parseTraceparent(`00-4bf92f3577b34da6a3ce929d0e0e4736-${"0".repeat(16)}-01`)).toBeNull();
    expect(parseTraceparent(null)).toBeNull();
  });
});

describe("createTracedFetch", () => {
  it("propagates traceparent, traceFlags, and x-request-id while preserving caller headers/body/signal", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    const tracedFetch = createTracedFetch({ fetchImpl });

    const ctx = {
      requestId: "req-abc",
      traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
      spanId: "00f067aa0ba902b7",
      traceFlags: "00"
    };
    const controller = new AbortController();

    const response = await runWithTraceContext(ctx, () =>
      tracedFetch("http://localhost:5003/api/inventory/check", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Custom": "value",
          "x-api-key": "should-never-leak"
        },
        body: JSON.stringify({ productId: "P101" }),
        signal: controller.signal
      })
    );

    expect(response.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const [url, options] = fetchImpl.mock.calls[0];
    expect(url).toBe("http://localhost:5003/api/inventory/check");
    expect(options.method).toBe("POST");
    expect(options.body).toBe(JSON.stringify({ productId: "P101" }));
    expect(options.signal).toBe(controller.signal);

    expect(options.headers.get("traceparent")).toBe(
      formatTraceparent(ctx.traceId, ctx.spanId, "00")
    );
    expect(options.headers.get("x-request-id")).toBe("req-abc");
    expect(options.headers.get("content-type")).toBe("application/json");
    expect(options.headers.get("x-custom")).toBe("value");
    expect(options.headers.get("x-api-key")).toBeNull();
  });

  it("works safely outside an active trace context and preserves fetch errors", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"));
    const tracedFetch = createTracedFetch({ fetchImpl });

    await expect(tracedFetch("http://localhost:5003/fail")).rejects.toThrow("ECONNREFUSED");
    expect(fetchImpl).toHaveBeenCalledWith("http://localhost:5003/fail", {});
  });

  it("restricts propagation to allowedOrigins when configured", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true });
    const tracedFetch = createTracedFetch({
      fetchImpl,
      allowedOrigins: ["http://localhost:5003"]
    });

    const ctx = {
      requestId: "req-1",
      traceId: generateTraceId(),
      spanId: generateSpanId(),
      traceFlags: "01"
    };

    await runWithTraceContext(ctx, async () => {
      await tracedFetch("http://localhost:5003/api/check");
      await tracedFetch("https://external.example.com/webhook");
    });

    expect(fetchImpl.mock.calls[0][1].headers.get("traceparent")).toBeTruthy();
    expect(fetchImpl.mock.calls[1][1].headers).toBeUndefined();
  });

  it("isolates AsyncLocalStorage context across concurrent async operations", async () => {
    const observed = [];
    const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    await Promise.all(
      [1, 2, 3, 4, 5].map((i) => {
        const ctx = {
          requestId: `req-${i}`,
          traceId: i.toString(16).padStart(32, "a"),
          spanId: i.toString(16).padStart(16, "b"),
          traceFlags: "01"
        };

        return runWithTraceContext(ctx, async () => {
          await delay((6 - i) * 10);
          const nested = await Promise.resolve().then(() => getTraceContext());
          observed.push({ expected: ctx.traceId, actual: nested.traceId });
        });
      })
    );

    expect(observed).toHaveLength(5);
    expect(observed.every((entry) => entry.expected === entry.actual)).toBe(true);
  });
});
