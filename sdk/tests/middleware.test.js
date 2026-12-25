import { describe, it, expect, vi } from "vitest";
import { EventEmitter } from "node:events";
import { createMiddleware, normalizeRoute, sanitizeFallbackPath } from "../src/middleware.js";
import { parseTraceparent, formatTraceparent, getTraceContext } from "../src/context.js";
import { INTERNAL_HEADER_NAME } from "../src/transport.js";

function createMockReqRes(overrides = {}) {
  const req = {
    method: "GET",
    baseUrl: "",
    url: "/api/products/123?token=secret",
    originalUrl: "/api/products/123?token=secret",
    headers: {
      authorization: "Bearer super-secret-jwt",
      cookie: "session=abc"
    },
    body: { password: "plaintext-password" },
    route: { path: "/api/products/:id" },
    ...overrides
  };

  const res = new EventEmitter();
  res.statusCode = 200;
  res.headersSent = false;
  res.writableEnded = false;
  res.headers = {};
  res.setHeader = vi.fn((name, val) => {
    res.headers[name.toLowerCase()] = val;
  });

  return { req, res };
}

describe("route normalization", () => {
  it("uses Express route templates combined with baseUrl", () => {
    expect(normalizeRoute({ baseUrl: "/api/products", route: { path: "/:id" } }, 200)).toBe(
      "/api/products/:id"
    );
    expect(normalizeRoute({ baseUrl: "/api/orders", route: { path: "/" } }, 201)).toBe(
      "/api/orders"
    );
  });

  it("normalizes unmatched 404 requests to /unmatched", () => {
    expect(normalizeRoute({ originalUrl: "/random/probe/abc" }, 404)).toBe("/unmatched");
  });

  it("strips query params and replaces numeric/ObjectId/UUID segments in fallback paths", () => {
    expect(sanitizeFallbackPath("/api/users/42?email=a@b.com")).toBe("/api/users/:id");
    expect(sanitizeFallbackPath("/api/orders/507f1f77bcf86cd799439011")).toBe("/api/orders/:id");
    expect(sanitizeFallbackPath("/api/items/550e8400-e29b-41d4-a716-446655440000")).toBe(
      "/api/items/:id"
    );
  });
});

describe("traceparent helpers", () => {
  it("parses valid W3C traceparent and rejects invalid or zero values", () => {
    const valid = formatTraceparent("a".repeat(32), "b".repeat(16));
    expect(parseTraceparent(valid)).toEqual({
      traceId: "a".repeat(32),
      parentSpanId: "b".repeat(16),
      flags: "01"
    });

    expect(parseTraceparent("invalid")).toBeNull();
    expect(parseTraceparent(`00-${"0".repeat(32)}-${"b".repeat(16)}-01`)).toBeNull();
  });
});

describe("traceOpsMiddleware", () => {
  it("captures safe metadata and excludes body, headers, cookies, and query strings", () => {
    const enqueue = vi.fn();
    const middleware = createMiddleware({
      serviceName: "demo-api",
      endpoint: "http://localhost:4000/api/v1/ingest",
      queue: { enqueue }
    });

    const { req, res } = createMockReqRes();
    let capturedContext = null;

    middleware(req, res, () => {
      capturedContext = getTraceContext();
    });

    res.writableEnded = true;
    res.emit("finish");
    res.emit("close");

    // Duplicate finish/close events must only emit one record.
    expect(enqueue).toHaveBeenCalledTimes(1);
    const event = enqueue.mock.calls[0][0];

    expect(event.serviceName).toBe("demo-api");
    expect(event.method).toBe("GET");
    expect(event.route).toBe("/api/products/:id");
    expect(event.statusCode).toBe(200);
    expect(event.isError).toBe(false);
    expect(event.outcome).toBe("completed");
    expect(event.durationMs).toBeGreaterThanOrEqual(0);
    expect(event.traceId).toBe(capturedContext.traceId);
    expect(event.spanId).toBe(capturedContext.spanId);

    // Privacy assertions.
    expect(event.body).toBeUndefined();
    expect(event.headers).toBeUndefined();
    expect(event.query).toBeUndefined();
    expect(JSON.stringify(event)).not.toContain("plaintext-password");
    expect(JSON.stringify(event)).not.toContain("super-secret-jwt");
    expect(JSON.stringify(event)).not.toContain("session=abc");
    expect(JSON.stringify(event)).not.toContain("token=secret");
  });

  it("distinguishes 5xx server errors from 4xx client errors", () => {
    const enqueue = vi.fn();
    const middleware = createMiddleware({
      serviceName: "demo-api",
      endpoint: "http://localhost:4000/api/v1/ingest",
      queue: { enqueue }
    });

    const clientErr = createMockReqRes();
    middleware(clientErr.req, clientErr.res, () => {});
    clientErr.res.statusCode = 404;
    clientErr.res.writableEnded = true;
    clientErr.res.emit("finish");

    const serverErr = createMockReqRes();
    middleware(serverErr.req, serverErr.res, () => {});
    serverErr.res.statusCode = 500;
    serverErr.res.writableEnded = true;
    serverErr.res.emit("finish");

    expect(enqueue.mock.calls[0][0].isError).toBe(false);
    expect(enqueue.mock.calls[1][0].isError).toBe(true);
  });

  it("records aborted requests when close fires before response ends", () => {
    const enqueue = vi.fn();
    const middleware = createMiddleware({
      serviceName: "demo-api",
      endpoint: "http://localhost:4000/api/v1/ingest",
      queue: { enqueue }
    });

    const { req, res } = createMockReqRes();
    middleware(req, res, () => {});
    res.writableEnded = false;
    res.emit("close");

    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue.mock.calls[0][0].outcome).toBe("aborted");
    expect(enqueue.mock.calls[0][0].statusCode).toBe(0);
    expect(enqueue.mock.calls[0][0].isError).toBe(false);
  });

  it("guards against duplicate instrumentation when multiple monitors wrap the same request", () => {
    const enqueueA = vi.fn();
    const enqueueB = vi.fn();
    const mwA = createMiddleware({
      serviceName: "svc-a",
      endpoint: "http://localhost:4000/api/v1/ingest",
      queue: { enqueue: enqueueA }
    });
    const mwB = createMiddleware({
      serviceName: "svc-b",
      endpoint: "http://localhost:4000/api/v1/ingest",
      queue: { enqueue: enqueueB }
    });

    const { req, res } = createMockReqRes();
    const next = vi.fn();

    mwA(req, res, () => mwB(req, res, next));
    res.writableEnded = true;
    res.emit("finish");

    expect(next).toHaveBeenCalledTimes(1);
    expect(enqueueA).toHaveBeenCalledTimes(1);
    expect(enqueueB).not.toHaveBeenCalled();
  });

  it("skips internal SDK requests and ignored paths to prevent recursion", () => {
    const enqueue = vi.fn();
    const middleware = createMiddleware({
      serviceName: "demo-api",
      endpoint: "http://localhost:4000/api/v1/ingest",
      queue: { enqueue },
      ignorePaths: ["/health", /^\/internal\//g]
    });

    const internal = createMockReqRes({
      headers: { [INTERNAL_HEADER_NAME]: "1" }
    });
    const health = createMockReqRes({ originalUrl: "/health", url: "/health" });
    const regexMatch1 = createMockReqRes({
      originalUrl: "/internal/metrics",
      url: "/internal/metrics"
    });
    const regexMatch2 = createMockReqRes({
      originalUrl: "/internal/ready?check=1",
      url: "/internal/ready?check=1"
    });
    const ingestReq = createMockReqRes({
      originalUrl: "/api/v1/ingest",
      url: "/api/v1/ingest"
    });

    for (const pair of [internal, health, regexMatch1, regexMatch2, ingestReq]) {
      middleware(pair.req, pair.res, () => {});
      pair.res.writableEnded = true;
      pair.res.emit("finish");
    }

    expect(enqueue).not.toHaveBeenCalled();

    const normalReq = createMockReqRes({
      originalUrl: "/api/orders",
      url: "/api/orders"
    });
    middleware(normalReq.req, normalReq.res, () => {});
    normalReq.res.writableEnded = true;
    normalReq.res.emit("finish");
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it("propagates parentSpanId and traceId from incoming traceparent header", () => {
    const enqueue = vi.fn();
    const middleware = createMiddleware({
      serviceName: "order-service",
      endpoint: "http://localhost:4000/api/v1/ingest",
      queue: { enqueue }
    });

    const traceId = "1".repeat(32);
    const parentSpanId = "2".repeat(16);
    const { req, res } = createMockReqRes({
      headers: { traceparent: formatTraceparent(traceId, parentSpanId) }
    });

    middleware(req, res, () => {});
    res.writableEnded = true;
    res.emit("finish");

    const event = enqueue.mock.calls[0][0];
    expect(event.traceId).toBe(traceId);
    expect(event.parentSpanId).toBe(parentSpanId);
    expect(event.spanId).not.toBe(parentSpanId);
  });

  it("never breaks request flow if queue.enqueue throws", () => {
    const enqueue = vi.fn(() => {
      throw new Error("queue exploded");
    });
    const middleware = createMiddleware({
      serviceName: "demo-api",
      endpoint: "http://localhost:4000/api/v1/ingest",
      queue: { enqueue }
    });

    const { req, res } = createMockReqRes();
    const next = vi.fn();

    expect(() => {
      middleware(req, res, next);
      res.writableEnded = true;
      res.emit("finish");
    }).not.toThrow();
    expect(next).toHaveBeenCalledTimes(1);
  });
});
