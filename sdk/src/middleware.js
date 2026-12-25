import crypto from "node:crypto";
import { performance } from "node:perf_hooks";
import {
  generateTraceId,
  generateSpanId,
  parseTraceparent,
  runWithTraceContext
} from "./context.js";
import { INTERNAL_HEADER_NAME } from "./transport.js";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OBJECT_ID_REGEX = /^[0-9a-f]{24}$/i;
const NUMERIC_ID_REGEX = /^\d+$/;
const MAX_FALLBACK_PATH_LENGTH = 200;
const INSTRUMENTED_SYMBOL = Symbol.for("traceops.instrumented");

function joinRouteParts(baseUrl, routePath) {
  const cleanBase = typeof baseUrl === "string" ? baseUrl.replace(/\/+$/, "") : "";
  const cleanPath = routePath === "/" ? "" : routePath;
  const combined = `${cleanBase}${cleanPath}` || "/";
  return combined.startsWith("/") ? combined : `/${combined}`;
}

export function sanitizeFallbackPath(rawPath) {
  if (typeof rawPath !== "string" || !rawPath) {
    return "/unmatched";
  }

  const withoutQuery = rawPath.split("?")[0].split("#")[0];
  const segments = withoutQuery
    .split("/")
    .filter(Boolean)
    .map((segment) => {
      if (
        NUMERIC_ID_REGEX.test(segment) ||
        OBJECT_ID_REGEX.test(segment) ||
        UUID_REGEX.test(segment)
      ) {
        return ":id";
      }
      return segment;
    });

  const normalized = `/${segments.join("/")}`;
  return normalized.length > MAX_FALLBACK_PATH_LENGTH
    ? normalized.slice(0, MAX_FALLBACK_PATH_LENGTH)
    : normalized;
}

export function normalizeRoute(req, statusCode = 200) {
  const routePath = req?.route?.path;

  if (typeof routePath === "string") {
    return joinRouteParts(req.baseUrl, routePath);
  }

  if (Array.isArray(routePath) && typeof routePath[0] === "string") {
    return joinRouteParts(req.baseUrl, routePath[0]);
  }

  // Group unmatched 404 probes under a constant fallback to avoid unbounded route cardinality.
  if (statusCode === 404) {
    return "/unmatched";
  }

  return sanitizeFallbackPath(req?.originalUrl || req?.url || "/");
}

function extractEndpointPath(endpoint) {
  try {
    return new URL(endpoint).pathname;
  } catch {
    return null;
  }
}

function shouldSkipRequest(req, ignoredPaths) {
  if (req?.headers?.[INTERNAL_HEADER_NAME]) {
    return true;
  }

  const rawUrl = req?.originalUrl || req?.url || "";
  const pathname = rawUrl.split("?")[0];

  return ignoredPaths.some((entry) => {
    if (typeof entry === "string") {
      return entry === pathname;
    }
    if (entry instanceof RegExp) {
      entry.lastIndex = 0;
      return entry.test(pathname);
    }
    return false;
  });
}

export function createMiddleware({ serviceName, endpoint, queue, ignorePaths = [] }) {
  const endpointPath = extractEndpointPath(endpoint);
  const ignoredSet = [...ignorePaths];
  if (endpointPath && !ignoredSet.includes(endpointPath)) {
    ignoredSet.push(endpointPath);
  }

  return function traceOpsMiddleware(req, res, next) {
    try {
      if (req[INSTRUMENTED_SYMBOL] || shouldSkipRequest(req, ignoredSet)) {
        return next();
      }
      req[INSTRUMENTED_SYMBOL] = true;

      const startPerf = performance.now();
      const startedAt = new Date().toISOString();

      const incomingTrace = parseTraceparent(req.headers?.traceparent);
      const traceId = incomingTrace?.traceId || generateTraceId();
      const parentSpanId = incomingTrace?.parentSpanId || null;
      const traceFlags = incomingTrace?.flags || "01";
      const spanId = generateSpanId();
      const requestId =
        typeof req.headers?.["x-request-id"] === "string" && req.headers["x-request-id"].trim()
          ? req.headers["x-request-id"].trim().slice(0, 128)
          : crypto.randomUUID();

      const traceContext = { requestId, traceId, spanId, parentSpanId, traceFlags };
      req.traceContext = traceContext;

      if (!res.headersSent) {
        res.setHeader("x-request-id", requestId);
      }

      let recorded = false;

      const recordEvent = (outcome) => {
        if (recorded) {
          return;
        }
        recorded = true;

        try {
          const durationMs = Math.max(0, Number((performance.now() - startPerf).toFixed(2)));
          const completedAt = new Date().toISOString();
          const rawStatus = Number.isInteger(res.statusCode) ? res.statusCode : 0;
          // If the client disconnected before headers were sent, Node's default 200 is misleading.
          const statusCode = outcome === "aborted" && !res.headersSent ? 0 : rawStatus;

          // Collect only safe request metadata — never bodies, auth headers, cookies, or queries.
          const event = {
            eventId: crypto.randomUUID(),
            requestId,
            traceId,
            spanId,
            parentSpanId,
            traceFlags,
            serviceName,
            method: (req.method || "GET").toUpperCase(),
            route: normalizeRoute(req, statusCode),
            statusCode,
            durationMs,
            isError: statusCode >= 500,
            outcome,
            startedAt,
            completedAt
          };

          queue.enqueue(event);
        } catch {
          // Monitoring failures must never disrupt the monitored application.
        }
      };

      res.on("finish", () => recordEvent("completed"));
      res.on("close", () => {
        if (!res.writableEnded) {
          recordEvent("aborted");
        }
      });

      return runWithTraceContext(traceContext, () => next());
    } catch {
      return next();
    }
  };
}
