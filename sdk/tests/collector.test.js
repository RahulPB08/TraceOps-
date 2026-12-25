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
});
