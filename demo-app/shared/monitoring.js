import { createTraceOps } from "@traceops/sdk";

/**
 * Shared TraceOps SDK factory for the multi-service demonstration apps.
 * Each service calls this with its own serviceName and shares the same project API key.
 */
export function createServiceMonitor({
  serviceName,
  apiKey = process.env.TRACEOPS_API_KEY || "",
  endpoint = process.env.TRACEOPS_ENDPOINT || "http://localhost:4000/api/v1/ingest",
  allowedTraceOrigins = [],
  batchSize = 10,
  flushInterval = 2000,
  fetchImpl = globalThis.fetch
}) {
  if (!apiKey) {
    process.stderr.write(
      `[${serviceName}] TRACEOPS_API_KEY not set; running without TraceOps export.\n`
    );
    return {
      middleware: (_req, _res, next) => next(),
      tracedFetch: fetchImpl,
      flush: async () => ({ sent: 0, dropped: 0 }),
      shutdown: async () => ({ queued: 0, sent: 0, dropped: 0 }),
      getStats: () => ({ queued: 0, sent: 0, dropped: 0, failedBatches: 0, isFlushing: false })
    };
  }

  return createTraceOps({
    apiKey,
    serviceName,
    endpoint,
    batchSize,
    flushInterval,
    allowedTraceOrigins,
    ignorePaths: ["/health"],
    fetchImpl,
    onError: (err) => {
      process.stderr.write(`[${serviceName}] ${err.message}\n`);
    }
  });
}

export function attachGracefulShutdown(server, monitor, serviceName) {
  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;

    server.close(async () => {
      const stats = await monitor.shutdown();
      process.stdout.write(
        `[${serviceName}] Shutdown complete (sent=${stats.sent}, dropped=${stats.dropped})\n`
      );
      process.exit(0);
    });
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
