import { describe, it, expect, vi } from "vitest";
import { EventQueue } from "../src/collector.js";

function makeEvent(id) {
  return { eventId: `evt-${id}` };
}

describe("EventQueue", () => {
  it("flushes immediately when batchSize is reached", async () => {
    const sendBatch = vi.fn().mockResolvedValue({ ok: true });
    const queue = new EventQueue({
      transport: { sendBatch },
      batchSize: 2,
      flushInterval: 0,
      maxQueueSize: 10
    });

    queue.enqueue(makeEvent(1));
    expect(sendBatch).not.toHaveBeenCalled();

    queue.enqueue(makeEvent(2));
    await queue.flush();

    expect(sendBatch).toHaveBeenCalledTimes(1);
    expect(sendBatch).toHaveBeenCalledWith([makeEvent(1), makeEvent(2)]);
    expect(queue.getStats().sent).toBe(2);
    expect(queue.getStats().queued).toBe(0);
  });

  it("enforces maxQueueSize using drop-oldest policy", () => {
    const sendBatch = vi.fn().mockResolvedValue({ ok: true });
    const queue = new EventQueue({
      transport: { sendBatch },
      batchSize: 100,
      flushInterval: 0,
      maxQueueSize: 3
    });

    queue.enqueue(makeEvent(1));
    queue.enqueue(makeEvent(2));
    queue.enqueue(makeEvent(3));
    queue.enqueue(makeEvent(4));

    const stats = queue.getStats();
    expect(stats.queued).toBe(3);
    expect(stats.dropped).toBe(1);
    expect(queue.queue.map((e) => e.eventId)).toEqual(["evt-2", "evt-3", "evt-4"]);
  });

  it("prevents overlapping flush operations", async () => {
    let resolveFlush;
    const sendBatch = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFlush = resolve;
        })
    );

    const queue = new EventQueue({
      transport: { sendBatch },
      batchSize: 2,
      flushInterval: 0,
      maxQueueSize: 10
    });

    queue.enqueue(makeEvent(1));
    const first = queue.flush();
    const second = queue.flush();

    expect(second).toBe(first);
    expect(sendBatch).toHaveBeenCalledTimes(1);

    resolveFlush({ ok: true });
    await first;
    expect(queue.getStats().isFlushing).toBe(false);
  });

  it("counts dropped batches cleanly when transport fails", async () => {
    const sendBatch = vi.fn().mockResolvedValue({ ok: false, retryable: true });
    const queue = new EventQueue({
      transport: { sendBatch },
      batchSize: 5,
      flushInterval: 0,
      maxQueueSize: 10
    });

    queue.enqueue(makeEvent(1));
    queue.enqueue(makeEvent(2));
    await queue.flush();

    const stats = queue.getStats();
    expect(stats.sent).toBe(0);
    expect(stats.dropped).toBe(2);
    expect(stats.failedBatches).toBe(1);
    expect(stats.queued).toBe(0);
  });

  it("drains remaining queued events on graceful shutdown", async () => {
    const sendBatch = vi.fn().mockResolvedValue({ ok: true });
    const queue = new EventQueue({
      transport: { sendBatch },
      batchSize: 2,
      flushInterval: 60000,
      maxQueueSize: 10
    });

    queue.start();
    queue.enqueue(makeEvent(1));
    queue.enqueue(makeEvent(2));
    queue.enqueue(makeEvent(3));

    const stats = await queue.shutdown();
    expect(stats.queued).toBe(0);
    expect(stats.sent).toBe(3);
  });

  it("drains burst tails promptly without waiting for flushInterval", async () => {
    const sendBatch = vi.fn().mockResolvedValue({ ok: true });
    const queue = new EventQueue({
      transport: { sendBatch },
      batchSize: 20,
      flushInterval: 60000,
      maxQueueSize: 100
    });

    queue.start();
    for (let i = 1; i <= 25; i += 1) {
      queue.enqueue(makeEvent(i));
    }

    await new Promise((resolve) => setTimeout(resolve, 40));

    expect(sendBatch).toHaveBeenCalledTimes(2);
    expect(queue.getStats().sent).toBe(25);
    expect(queue.getStats().queued).toBe(0);
    await queue.shutdown();
  });

  it("drains all 300 queued events during shutdown when backend is healthy", async () => {
    const sendBatch = vi.fn().mockImplementation(async (batch) => ({
      ok: true,
      deliveredCount: batch.length
    }));
    const queue = new EventQueue({
      transport: { sendBatch },
      batchSize: 20,
      flushInterval: 60000,
      maxQueueSize: 1000
    });

    // Queue 300 events directly (simulating a burst already buffered before shutdown).
    for (let i = 1; i <= 300; i += 1) {
      queue.queue.push(makeEvent(i));
      queue.diagnostics.recordCollected(queue.queue.length, 0);
    }

    const stats = await queue.shutdown();
    expect(stats.eventsDelivered).toBe(300);
    expect(stats.eventsDropped).toBe(0);
    expect(stats.queuedEvents).toBe(0);
  });
});
