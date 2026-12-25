import { EventQueue } from "./collector.js";
import { HttpTransport } from "./transport.js";
import { createMiddleware, normalizeRoute, sanitizeFallbackPath } from "./middleware.js";
import { DiagnosticCounters, createInstanceIdentity, SDK_VERSION } from "./diagnostics.js";
import { HealthReporter, deriveHealthEndpoint } from "./healthReporter.js";
import {
  getTraceContext,
  parseTraceparent,
  formatTraceparent,
  isValidTraceId,
  isValidSpanId,
  createTraceHeaders,
  createTracedFetch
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

  const {
    batchSize,
    maxQueueSize,
    requestTimeoutMs,
    maxRetries,
    flushInterval,
    flushIntervalMs,
    ignorePaths
  } = options;

  if (batchSize !== undefined && (!Number.isInteger(batchSize) || batchSize < 1)) {
    throw new RangeError("TraceOps batchSize must be a positive integer (>= 1)");
  }

  if (maxQueueSize !== undefined && (!Number.isInteger(maxQueueSize) || maxQueueSize < 1)) {
    throw new RangeError("TraceOps maxQueueSize must be a positive integer (>= 1)");
  }

  const effectiveBatchSize = batchSize ?? 20;
  const effectiveMaxQueueSize = maxQueueSize ?? 1000;
  if (effectiveBatchSize > effectiveMaxQueueSize) {
    throw new RangeError("TraceOps batchSize cannot exceed maxQueueSize");
  }

  if (
    requestTimeoutMs !== undefined &&
    (typeof requestTimeoutMs !== "number" ||
      !Number.isFinite(requestTimeoutMs) ||
      requestTimeoutMs <= 0)
  ) {
    throw new RangeError("TraceOps requestTimeoutMs must be a positive finite number");
  }

  if (maxRetries !== undefined && (!Number.isInteger(maxRetries) || maxRetries < 0)) {
    throw new RangeError("TraceOps maxRetries must be a non-negative integer (>= 0)");
  }

  const effectiveInterval = flushIntervalMs ?? flushInterval;
  if (
    effectiveInterval !== undefined &&
    (typeof effectiveInterval !== "number" ||
      !Number.isFinite(effectiveInterval) ||
      effectiveInterval < 0)
  ) {
    throw new RangeError("TraceOps flushInterval must be a non-negative finite number");
  }

  if (ignorePaths !== undefined) {
    if (
      !Array.isArray(ignorePaths) ||
      ignorePaths.some((entry) => typeof entry !== "string" && !(entry instanceof RegExp))
    ) {
      throw new TypeError("TraceOps ignorePaths must be an array of strings or RegExp patterns");
    }
  }
}

export function createTraceOps(options = {}) {
  if (!options || typeof options !== "object") {
    throw new TypeError("TraceOps configuration object is required");
  }

  const { enabled = true, fetchImpl = globalThis.fetch } = options;

  // Disabled mode: zero timers, zero telemetry collection, safe no-op middleware.
  if (enabled === false) {
    const identity = createInstanceIdentity({
      serviceName:
        typeof options.serviceName === "string" && options.serviceName.trim()
          ? options.serviceName.trim()
          : "disabled",
      sdkVersion: SDK_VERSION
    });
    const diagnostics = new DiagnosticCounters({ identity, queueCapacity: 0 });
    return {
      middleware: (_req, _res, next) => next(),
      instanceId: identity.instanceId,
      sdkVersion: SDK_VERSION,
      enabled: false,
      flush: async () => ({ sent: 0, dropped: 0 }),
      reportHealth: async () => ({ ok: false, skipped: true }),
      shutdown: async () => diagnostics.snapshot({ isFlushing: false, queueLength: 0 }),
      getStats: () => diagnostics.snapshot({ isFlushing: false, queueLength: 0 }),
      getTraceContext,
      createTraceHeaders,
      tracedFetch: createTracedFetch({
        fetchImpl,
        allowedOrigins: options.allowedTraceOrigins || []
      })
    };
  }

  validateOptions(options);

  const {
    apiKey,
    serviceName,
    endpoint,
    batchSize = 20,
    flushInterval,
    flushIntervalMs,
    maxQueueSize = 1000,
    requestTimeoutMs = 3000,
    maxRetries = 2,
    baseBackoffMs = 200,
    ignorePaths = [],
    allowedTraceOrigins = [],
    diagnostics: diagnosticOptions = {},
    onError = null
  } = options;

  const effectiveFlushInterval = flushIntervalMs ?? flushInterval ?? 5000;
  const trimmedEndpoint = endpoint.trim();
  const trimmedApiKey = apiKey.trim();
  const trimmedServiceName = serviceName.trim();

  const identity = createInstanceIdentity({
    serviceName: trimmedServiceName,
    sdkVersion: SDK_VERSION
  });
  const diagnostics = new DiagnosticCounters({
    identity,
    queueCapacity: maxQueueSize
  });

  const transport = new HttpTransport({
    endpoint: trimmedEndpoint,
    apiKey: trimmedApiKey,
    timeoutMs: requestTimeoutMs,
    maxRetries,
    baseBackoffMs,
    fetchImpl,
    diagnostics,
    onError
  });

  const queue = new EventQueue({
    transport,
    batchSize,
    flushInterval: effectiveFlushInterval,
    maxQueueSize,
    diagnostics
  });

  const healthEndpoint = diagnosticOptions.endpoint || deriveHealthEndpoint(trimmedEndpoint);
  const healthReporter = new HealthReporter({
    endpoint: healthEndpoint,
    apiKey: trimmedApiKey,
    getSnapshot: () => queue.getStats(),
    enabled: diagnosticOptions.enabled !== false,
    reportIntervalMs: diagnosticOptions.reportIntervalMs,
    requestTimeoutMs: diagnosticOptions.requestTimeoutMs ?? requestTimeoutMs,
    fetchImpl,
    onReportSuccess: () => diagnostics.recordHealthReportSuccess(),
    onError
  });

  const reportHealth = (opts) => healthReporter.sendReport(opts);

  queue.start();
  healthReporter.start();

  const middleware = createMiddleware({
    serviceName: trimmedServiceName,
    endpoint: trimmedEndpoint,
    queue,
    ignorePaths
  });

  const tracedFetch = createTracedFetch({
    fetchImpl,
    allowedOrigins: allowedTraceOrigins
  });

  let shutdownPromise = null;

  return {
    middleware,
    instanceId: identity.instanceId,
    sdkVersion: SDK_VERSION,
    enabled: true,
    flush: () => queue.flush(),
    reportHealth,
    shutdown: (opts) => {
      if (!shutdownPromise) {
        shutdownPromise = (async () => {
          const stats = await queue.shutdown(opts);
          await healthReporter.shutdown();
          return stats;
        })();
      }
      return shutdownPromise;
    },
    getStats: () => queue.getStats(),
    getTraceContext,
    createTraceHeaders,
    tracedFetch
  };
}

export {
  normalizeRoute,
  sanitizeFallbackPath,
  parseTraceparent,
  formatTraceparent,
  isValidTraceId,
  isValidSpanId,
  getTraceContext,
  createTraceHeaders,
  createTracedFetch,
  SDK_VERSION
};
