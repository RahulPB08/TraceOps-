import { DiagnosticCounters, createInstanceIdentity } from "./diagnostics.js";

const DEFAULT_BATCH_SIZE = 20;
const DEFAULT_FLUSH_INTERVAL_MS = 5000;
const DEFAULT_MAX_QUEUE_SIZE = 1000;

export class EventQueue {
  constructor({
    transport,
    batchSize = DEFAULT_BATCH_SIZE,
    flushInterval = DEFAULT_FLUSH_INTERVAL_MS,
    maxQueueSize = DEFAULT_MAX_QUEUE_SIZE,
    diagnostics = null
  }) {
    this.transport = transport;
    this.batchSize = batchSize;
    this.flushInterval = flushInterval;
    this.maxQueueSize = maxQueueSize;
    this.diagnostics =
      diagnostics ||
      new DiagnosticCounters({
        identity: createInstanceIdentity({ serviceName: "unknown" }),
        queueCapacity: maxQueueSize
      });

    this.queue = [];
    this.isFlushing = false;
    this.activeFlushPromise = null;
    this.timer = null;
    this.acceptingEvents = true;
    this.shuttingDown = false;
  }

  start() {
    if (this.timer || this.flushInterval <= 0) {
      return;
    }

    this.timer = setInterval(() => {
      void this.flush();
    }, this.flushInterval);

    // Prevent the background timer from keeping the Node.js event loop alive on exit.
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  enqueue(event) {
    if (!this.acceptingEvents) {
      return;
    }

    let overflowDropped = 0;
    // Drop-oldest policy keeps memory bounded while favoring the most recent telemetry.
    if (this.queue.length >= this.maxQueueSize) {
      this.queue.shift();
      overflowDropped = 1;
    }

    this.queue.push(event);
    this.diagnostics.recordCollected(this.queue.length, overflowDropped);

    if (this.queue.length >= this.batchSize) {
      void this.flush();
    }
  }

  flush() {
    if (this.isFlushing) {
      return this.activeFlushPromise;
    }

    if (this.queue.length === 0) {
      return Promise.resolve({ sent: 0, dropped: 0 });
    }

    this.isFlushing = true;
    const batch = this.queue.splice(0, this.batchSize);
    this.diagnostics.recordBatchStart(batch.length, this.queue.length);

    this.activeFlushPromise = (async () => {
      let shouldContinueDrain = false;
      try {
        const result = await this.transport.sendBatch(batch);
        if (result.ok) {
          const delivered =
            typeof result.deliveredCount === "number" ? result.deliveredCount : batch.length;
          this.diagnostics.recordBatchSuccess(batch.length, delivered, this.queue.length);
          shouldContinueDrain = this.queue.length > 0 && !this.shuttingDown;
          return { sent: delivered, dropped: batch.length - delivered };
        }

        this.diagnostics.recordBatchFailure(batch.length, {
          retryable: result.retryable !== false,
          status: result.status || 0,
          remainingQueueLength: this.queue.length
        });
        return { sent: 0, dropped: batch.length };
      } catch {
        this.diagnostics.recordBatchFailure(batch.length, {
          retryable: true,
          status: 0,
          remainingQueueLength: this.queue.length
        });
        return { sent: 0, dropped: batch.length };
      } finally {
        this.isFlushing = false;
        this.activeFlushPromise = null;
        if (shouldContinueDrain) {
          const followUp = setImmediate(() => {
            if (!this.shuttingDown && this.queue.length > 0) {
              void this.flush();
            }
          });
          followUp.unref?.();
        }
      }
    })();

    return this.activeFlushPromise;
  }

  async shutdown({ maxDrainRounds, timeoutMs = 5000 } = {}) {
    this.acceptingEvents = false;
    this.shuttingDown = true;
    this.stop();

    if (this.activeFlushPromise) {
      await this.activeFlushPromise;
    }

    const effectiveMaxRounds =
      maxDrainRounds ??
      Math.max(10, Math.ceil(this.maxQueueSize / Math.max(1, this.batchSize)) + 2);
    const deadline = Date.now() + timeoutMs;

    let rounds = 0;
    while (this.queue.length > 0 && rounds < effectiveMaxRounds && Date.now() < deadline) {
      await this.flush();
      rounds += 1;
    }

    // Account for any events still pending after the bounded shutdown drain completes.
    if (this.queue.length > 0) {
      const remaining = this.queue.length;
      this.queue.length = 0;
      this.diagnostics.recordShutdownDrop(remaining);
    }

    return this.getStats();
  }

  getStats() {
    return this.diagnostics.snapshot({
      isFlushing: this.isFlushing,
      queueLength: this.queue.length
    });
  }
}
