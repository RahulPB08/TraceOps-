import crypto from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";

const traceStorage = new AsyncLocalStorage();

// W3C Trace Context version 00: 00-<32 hex traceId>-<16 hex spanId>-<2 hex flags>
const TRACEPARENT_REGEX = /^00-([a-f0-9]{32})-([a-f0-9]{16})-([a-f0-9]{2})$/;
const ZERO_TRACE_ID = "0".repeat(32);
const ZERO_SPAN_ID = "0".repeat(16);

export function generateTraceId() {
  return crypto.randomBytes(16).toString("hex");
}

export function generateSpanId() {
  return crypto.randomBytes(8).toString("hex");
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
  if (traceId === ZERO_TRACE_ID || parentSpanId === ZERO_SPAN_ID) {
    return null;
  }

  return { traceId, parentSpanId, flags };
}

export function formatTraceparent(traceId, spanId, flags = "01") {
  return `00-${traceId}-${spanId}-${flags}`;
}

export function runWithTraceContext(context, fn) {
  return traceStorage.run(context, fn);
}

export function getTraceContext() {
  return traceStorage.getStore() || null;
}

export function createTraceHeaders(baseHeaders = {}) {
  const ctx = getTraceContext();
  if (!ctx) {
    return { ...baseHeaders };
  }

  return {
    ...baseHeaders,
    traceparent: formatTraceparent(ctx.traceId, ctx.spanId),
    "x-request-id": ctx.requestId
  };
}
