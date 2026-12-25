import { EventQueue } from "./collector.js";
import { HttpTransport } from "./transport.js";
import { createMiddleware, normalizeRoute, sanitizeFallbackPath } from "./middleware.js";
import {
  getTraceContext,
  parseTraceparent,
  formatTraceparent,
  createTraceHeaders
} from "./context.js";

function validateOptions(options) {
  if (!options || typeof options !== "object") {
    throw new TypeError("TraceOps configuration object is required");
  }

  const { apiKey, serviceName, endpoint } = options;

  if (typeof apiKey !== "string" || !apiKey.trim()) {
    throw new TypeError("TraceOps requires a non-empty apiKey string");
  }

  if (typeof serviceName !== "string" || !serviceName.trim()) {
    throw new TypeError("TraceOps requires a non-empty serviceName string");
  }

  if (typeof endpoint !== "string" || !endpoint.trim()) {
    throw new TypeError("TraceOps requires a non-empty endpoint URL string");
  }

  try {
    new URL(endpoint);
  } catch {
    throw new TypeError("TraceOps endpoint must be a valid absolute URL");
  }
}

export function createTraceOps(options) {
  validateOptions(options);

  const {
    apiKey,
    serviceName,
    endpoint,
    batchSize = 20,
    flushInterval = 5000,
    maxQueueSize = 1000,
    requestTimeoutMs = 3000,
    maxRetries = 2,
    baseBackoffMs = 200,
    ignorePaths = [],
    fetchImpl = globalThis.fetch,
    onError = null
  } = options;

  const transport = new HttpTransport({
    endpoint: endpoint.trim(),
    apiKey: apiKey.trim(),
    timeoutMs: requestTimeoutMs,
    maxRetries,
    baseBackoffMs,
    fetchImpl,
    onError
  });

  const queue = new EventQueue({
    transport,
    batchSize,
    flushInterval,
    maxQueueSize
  });

  queue.start();

  const middleware = createMiddleware({
    serviceName: serviceName.trim(),
    endpoint: endpoint.trim(),
    queue,
    ignorePaths
  });

  return {
    middleware,
    flush: () => queue.flush(),
    shutdown: (opts) => queue.shutdown(opts),
    getStats: () => queue.getStats(),
    getTraceContext,
    createTraceHeaders
  };
}

export {
  normalizeRoute,
  sanitizeFallbackPath,
  parseTraceparent,
  formatTraceparent,
  getTraceContext,
  createTraceHeaders
};
