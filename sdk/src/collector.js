const DEFAULT_BATCH_SIZE = 20;
const DEFAULT_FLUSH_INTERVAL_MS = 5000;
const DEFAULT_MAX_QUEUE_SIZE = 1000;

export class EventQueue {
  constructor({
    transport,
    batchSize = DEFAULT_BATCH_SIZE,
    flushInterval = DEFAULT_FLUSH_INTERVAL_MS,
    maxQueueSize = DEFAULT_MAX_QUEUE_SIZE
  }) {
    this.transport = transport;
    this.batchSize = batchSize;
    this.flushInterval = flushInterval;
    this.maxQueueSize = maxQueueSize;

    this.queue = [];
    this.isFlushing = false;
    this.activeFlushPromise = null;
    this.timer = null;

    this.stats = {
      sent: 0,
      dropped: 0,
      failedBatches: 0
    };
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
    // Drop-oldest policy keeps memory bounded while favoring the most recent telemetry.
    if (this.queue.length >= this.maxQueueSize) {
      this.queue.shift();
      this.stats.dropped += 1;
    }

    this.queue.push(event);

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

    this.activeFlushPromise = (async () => {
      try {
        const result = await this.transport.sendBatch(batch);
        if (result.ok) {
          this.stats.sent += batch.length;
          return { sent: batch.length, dropped: 0 };
        }

        this.stats.failedBatches += 1;
        this.stats.dropped += batch.length;
        return { sent: 0, dropped: batch.length };
      } catch {
        this.stats.failedBatches += 1;
        this.stats.dropped += batch.length;
        return { sent: 0, dropped: batch.length };
      } finally {
        this.isFlushing = false;
        this.activeFlushPromise = null;
      }
    })();

    return this.activeFlushPromise;
  }

  async shutdown({ maxDrainRounds = 10 } = {}) {
    this.stop();

    if (this.activeFlushPromise) {
      await this.activeFlushPromise;
    }

    let rounds = 0;
    while (this.queue.length > 0 && rounds < maxDrainRounds) {
      await this.flush();
      rounds += 1;
    }

    return this.getStats();
  }

  getStats() {
    return {
      queued: this.queue.length,
      sent: this.stats.sent,
      dropped: this.stats.dropped,
      failedBatches: this.stats.failedBatches,
      isFlushing: this.isFlushing
    };
  }
}
