import { INTERNAL_HEADER_NAME } from "./transport.js";

const DEFAULT_REPORT_INTERVAL_MS = 60000;
const MIN_REPORT_INTERVAL_MS = 10000;
const DEFAULT_TIMEOUT_MS = 3000;
const ERROR_LOG_COOLDOWN_MS = 60000;

export function deriveHealthEndpoint(ingestEndpoint) {
  try {
    const parsed = new URL(ingestEndpoint);
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    parsed.pathname = `${cleanPath}/sdk-health`;
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Lightweight background reporter sending cumulative diagnostic snapshots.
 * Never buffers failed snapshots in an unbounded queue; preserves sequence on retry.
 */
export class HealthReporter {
  constructor({
    endpoint,
    apiKey,
    getSnapshot,
    enabled = true,
    reportIntervalMs = DEFAULT_REPORT_INTERVAL_MS,
    requestTimeoutMs = DEFAULT_TIMEOUT_MS,
    retryBackoffMs = 200,
    fetchImpl = globalThis.fetch,
    onReportSuccess = null,
    onError = null
  }) {
    this.endpoint = endpoint;
    this.apiKey = apiKey;
    this.getSnapshot = getSnapshot;
    this.enabled = Boolean(enabled && endpoint);
    this.reportIntervalMs = Math.max(
      MIN_REPORT_INTERVAL_MS,
      Number(reportIntervalMs) || DEFAULT_REPORT_INTERVAL_MS
    );
    this.requestTimeoutMs = Math.max(100, Number(requestTimeoutMs) || DEFAULT_TIMEOUT_MS);
    this.retryBackoffMs = Math.max(
      0,
      Number.isFinite(Number(retryBackoffMs)) ? Number(retryBackoffMs) : 200
    );
    this.fetchImpl = fetchImpl;
    this.onReportSuccess = onReportSuccess;
    this.onError = onError;

    this.sequence = 0;
    this.timer = null;
    this.inFlight = false;
    this.activePromise = null;
    this.lastErrorReportMs = 0;
  }

  reportError(message) {
    if (typeof this.onError !== "function") return;
    const now = Date.now();
    if (now - this.lastErrorReportMs < ERROR_LOG_COOLDOWN_MS) return;
    this.lastErrorReportMs = now;
    try {
      this.onError(new Error(message));
    } catch {
      // Never allow diagnostic error callbacks to break the host application.
    }
  }

  start() {
    if (!this.enabled || this.timer) return;
    this.timer = setInterval(() => {
      void this.sendReport();
    }, this.reportIntervalMs);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  buildPayload(sequence, { isShutdown = false } = {}) {
    const snap = this.getSnapshot();
    const reportedAt = new Date().toISOString();

    return {
      instanceId: snap.instanceId,
      sequence,
      serviceName: snap.serviceName,
      sdkVersion: snap.sdkVersion,
      startedAt: snap.startedAt,
      reportedAt,
      reportIntervalMs: this.reportIntervalMs,
      isShutdown,
      counters: {
        eventsCollected: snap.eventsCollected,
        eventsDelivered: snap.eventsDelivered,
        eventsDropped: snap.eventsDropped,
        queuedEvents: snap.queuedEvents,
        inFlightEvents: snap.inFlightEvents,
        batchAttempts: snap.batchAttempts,
        successfulBatches: snap.successfulBatches,
        failedBatches: snap.failedBatches,
        retryAttempts: snap.retryAttempts,
        timeouts: snap.timeouts,
        networkFailures: snap.networkFailures,
        httpRejections: snap.httpRejections,
        consecutiveFailures: snap.consecutiveFailures
      },
      droppedByReason: snap.droppedByReason,
      queue: {
        capacity: snap.queueCapacity,
        maxObservedSize: snap.maxObservedQueueSize
      },
      timestamps: {
        lastCollectedAt: snap.lastCollectedAt,
        lastSuccessfulDeliveryAt: snap.lastSuccessfulDeliveryAt,
        lastFailedDeliveryAt: snap.lastFailedDeliveryAt,
        lastFlushAt: snap.lastFlushAt
      }
    };
  }

  sendReport({ isShutdown = false, maxAttempts = 2 } = {}) {
    if (!this.enabled) {
      return Promise.resolve({ ok: false, skipped: true });
    }
    if (this.inFlight && !isShutdown) {
      return this.activePromise;
    }

    this.sequence += 1;
    const sequence = this.sequence;
    const payload = JSON.stringify(this.buildPayload(sequence, { isShutdown }));

    this.inFlight = true;
    const promise = (async () => {
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), this.requestTimeoutMs);
        timeoutId.unref?.();

        try {
          const response = await this.fetchImpl(this.endpoint, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-api-key": this.apiKey,
              [INTERNAL_HEADER_NAME]: "1"
            },
            body: payload,
            signal: controller.signal
          });
          clearTimeout(timeoutId);

          if (response.ok) {
            if (typeof this.onReportSuccess === "function") {
              try {
                this.onReportSuccess();
              } catch {
                // Never allow diagnostic callbacks to break the host application.
              }
            }
            return { ok: true, status: response.status, sequence, attempts: attempt };
          }

          if (
            response.status >= 400 &&
            response.status < 500 &&
            response.status !== 408 &&
            response.status !== 429
          ) {
            this.reportError(`TraceOps SDK health report rejected with HTTP ${response.status}`);
            return { ok: false, status: response.status, sequence, attempts: attempt };
          }
        } catch (err) {
          clearTimeout(timeoutId);
          if (attempt === maxAttempts) {
            const reason = err?.name === "AbortError" ? "timeout" : "network error";
            this.reportError(`TraceOps SDK health report failed (${reason})`);
          }
        }

        if (attempt < maxAttempts && this.retryBackoffMs > 0) {
          await new Promise((resolve) => {
            const timer = setTimeout(resolve, this.retryBackoffMs * attempt);
            timer.unref?.();
          });
        }
      }

      return { ok: false, status: 0, sequence, attempts: maxAttempts };
    })().finally(() => {
      this.inFlight = false;
      this.activePromise = null;
    });

    this.activePromise = promise;
    return promise;
  }

  async shutdown() {
    this.stop();
    if (this.activePromise) {
      await this.activePromise;
    }
    return this.sendReport({ isShutdown: true, maxAttempts: 1 });
  }
}
