import crypto from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";

const traceStorage = new AsyncLocalStorage();

// W3C Trace Context version 00: 00-<32 hex traceId>-<16 hex spanId>-<2 hex flags>
const TRACEPARENT_REGEX = /^00-([a-f0-9]{32})-([a-f0-9]{16})-([a-f0-9]{2})$/;
const TRACE_ID_REGEX = /^[a-f0-9]{32}$/;
const SPAN_ID_REGEX = /^[a-f0-9]{16}$/;
const TRACE_FLAGS_REGEX = /^[a-f0-9]{2}$/;
const ZERO_TRACE_ID = "0".repeat(32);
const ZERO_SPAN_ID = "0".repeat(16);

export const DEFAULT_TRACE_FLAGS = "01";

export function generateTraceId() {
  return crypto.randomBytes(16).toString("hex");
}

export function generateSpanId() {
  return crypto.randomBytes(8).toString("hex");
}

export function isValidTraceId(value) {
  return typeof value === "string" && TRACE_ID_REGEX.test(value) && value !== ZERO_TRACE_ID;
}

export function isValidSpanId(value) {
  return typeof value === "string" && SPAN_ID_REGEX.test(value) && value !== ZERO_SPAN_ID;
}

export function normalizeTraceFlags(value) {
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (TRACE_FLAGS_REGEX.test(normalized)) {
      return normalized;
    }
  }
  return DEFAULT_TRACE_FLAGS;
}

export function parseTraceparent(header) {
  if (typeof header !== "string") {
    return null;
  }

  const match = header.trim().toLowerCase().match(TRACEPARENT_REGEX);
  if (!match) {
    return null;
  }

  const [, traceId, parentSpanId, flags] = match;
  if (!isValidTraceId(traceId) || !isValidSpanId(parentSpanId)) {
    return null;
  }

  return { traceId, parentSpanId, flags };
}

export function formatTraceparent(traceId, spanId, flags = DEFAULT_TRACE_FLAGS) {
  const safeFlags = normalizeTraceFlags(flags);
  return `00-${traceId}-${spanId}-${safeFlags}`;
}

export function runWithTraceContext(context, fn) {
  return traceStorage.run(context, fn);
}

export function getTraceContext() {
  return traceStorage.getStore() || null;
}

function isAllowedDestination(url, allowedOrigins) {
  if (!Array.isArray(allowedOrigins) || allowedOrigins.length === 0) {
    return true;
  }

  try {
    const targetOrigin = new URL(url.toString()).origin;
    return allowedOrigins.includes(targetOrigin);
  } catch {
    return false;
  }
}

export function createTraceHeaders(baseHeaders = {}) {
  const headers = new Headers(baseHeaders);
  const ctx = getTraceContext();
  if (!ctx) {
    return headers;
  }

  headers.set("traceparent", formatTraceparent(ctx.traceId, ctx.spanId, ctx.traceFlags));
  if (ctx.requestId) {
    headers.set("x-request-id", ctx.requestId);
  }

  return headers;
}

/**
 * Create an explicit outgoing fetch wrapper that propagates W3C traceparent
 * context without monkey-patching global fetch or leaking TraceOps API keys.
 */
export function createTracedFetch({ fetchImpl = globalThis.fetch, allowedOrigins = [] } = {}) {
  return function tracedFetch(url, options = {}) {
    const ctx = getTraceContext();
    const shouldPropagate = Boolean(ctx && isAllowedDestination(url, allowedOrigins));

    if (!shouldPropagate) {
      return fetchImpl(url, options);
    }

    const headers = new Headers(options.headers || undefined);
    // Never forward TraceOps ingestion API keys to downstream application services.
    headers.delete("x-api-key");
    headers.delete("x-traceops-sdk-internal");

    headers.set("traceparent", formatTraceparent(ctx.traceId, ctx.spanId, ctx.traceFlags));
    if (ctx.requestId) {
      headers.set("x-request-id", ctx.requestId);
    }

    return fetchImpl(url, {
      ...options,
      headers
    });
  };
}
