import { describe, expect, it, vi } from "vitest";
import { createSseParser } from "../src/realtime/sseParser.js";
import { getReconnectDelayMs, shouldReconnectForStatus } from "../src/realtime/reconnectPolicy.js";

describe("createSseParser", () => {
  it("parses split chunks, multiple events per chunk, CRLF, multiline data, comments, and ignores invalid JSON", () => {
    const events = [];
    const comments = [];
    const retries = [];
    const parser = createSseParser({
      onEvent: (e) => events.push(e),
      onComment: (c) => comments.push(c),
      onRetry: (r) => retries.push(r)
    });

    parser.feed("retry: 3000\r\n\r\n: heartbeat\r\n\r\n");
    expect(retries).toEqual([3000]);
    expect(comments).toEqual(["heartbeat"]);

    // Split a single event across two chunks
    parser.feed('id: evt-1\nevent: incident.created\ndata: {"title":');
    expect(events).toHaveLength(0);
    parser.feed(' "Outage"}\n\n');
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({
      id: "evt-1",
      event: "incident.created",
      data: { title: "Outage" }
    });

    // Invalid JSON is skipped safely; subsequent valid event parses normally
    parser.feed(
      'id: bad\nevent: x\ndata: {not-json}\n\nid: evt-2\nevent: metrics.invalidated\ndata: {"acceptedCount": 4}\n\n'
    );
    expect(events).toHaveLength(2);
    expect(events[1].id).toBe("evt-2");
    expect(events[1].data.acceptedCount).toBe(4);
  });

  it("handles multiline data lines joined with LF", () => {
    const onEvent = vi.fn();
    const parser = createSseParser({ onEvent });
    parser.feed('id: m1\nevent: test\ndata: {"a":\ndata: 1}\n\n');
    expect(onEvent).toHaveBeenCalledWith({ id: "m1", event: "test", data: { a: 1 } });
  });
});

describe("reconnectPolicy", () => {
  it("applies bounded exponential backoff and stops reconnecting on 401/403/404", () => {
    expect(getReconnectDelayMs(1, { randomFn: () => 0 })).toBe(1000);
    expect(getReconnectDelayMs(2, { randomFn: () => 0 })).toBe(2000);
    expect(getReconnectDelayMs(3, { randomFn: () => 0 })).toBe(4000);
    expect(getReconnectDelayMs(10, { randomFn: () => 1 })).toBe(30000);
    expect(getReconnectDelayMs(1, { serverRetryMs: 5000 })).toBe(5000);

    expect(shouldReconnectForStatus(401)).toBe(false);
    expect(shouldReconnectForStatus(403)).toBe(false);
    expect(shouldReconnectForStatus(404)).toBe(false);
    expect(shouldReconnectForStatus(429)).toBe(true);
    expect(shouldReconnectForStatus(503)).toBe(true);
  });
});
