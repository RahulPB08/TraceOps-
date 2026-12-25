import { describe, it, expect, vi } from "vitest";
import { HttpTransport, INTERNAL_HEADER_NAME } from "../src/transport.js";

describe("HttpTransport", () => {
  it("sends x-api-key and internal recursion-guard header on POST", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, status: 202 });
    const transport = new HttpTransport({
      endpoint: "http://localhost:4000/api/v1/ingest",
      apiKey: "to_live_secret_test",
      fetchImpl,
      baseBackoffMs: 1
    });

    const res = await transport.sendBatch([{ eventId: "e1" }]);
    expect(res).toEqual({ ok: true, status: 202, attempts: 1, deliveredCount: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const [url, options] = fetchImpl.mock.calls[0];
    expect(url).toBe("http://localhost:4000/api/v1/ingest");
    expect(options.method).toBe("POST");
    expect(options.headers["x-api-key"]).toBe("to_live_secret_test");
    expect(options.headers[INTERNAL_HEADER_NAME]).toBe("1");
  });

  it("retries transient 5xx failures up to maxRetries then stops", async () => {
    const onError = vi.fn();
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, status: 202 });

    const transport = new HttpTransport({
      endpoint: "http://localhost:4000/api/v1/ingest",
      apiKey: "to_live_secret_test",
      maxRetries: 2,
      baseBackoffMs: 1,
      fetchImpl,
      onError
    });

    const res = await transport.sendBatch([{ eventId: "e1" }]);
    expect(res).toEqual({ ok: true, status: 202, attempts: 3, deliveredCount: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(onError).not.toHaveBeenCalled();
  });

  it("does not retry non-retryable 401/400 responses and never leaks apiKey in error text", async () => {
    const onError = vi.fn();
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 401 });
    const rawKey = "to_live_super_secret_value";

    const transport = new HttpTransport({
      endpoint: "http://localhost:4000/api/v1/ingest",
      apiKey: rawKey,
      maxRetries: 2,
      baseBackoffMs: 1,
      fetchImpl,
      onError
    });

    const res = await transport.sendBatch([{ eventId: "e1" }]);
    expect(res).toEqual({ ok: false, retryable: false, status: 401, attempts: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0].message).not.toContain(rawKey);
  });

  it("handles network failures and timeouts without throwing", async () => {
    const onError = vi.fn();
    const fetchImpl = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"));

    const transport = new HttpTransport({
      endpoint: "http://localhost:4000/api/v1/ingest",
      apiKey: "to_live_secret_test",
      maxRetries: 1,
      baseBackoffMs: 1,
      fetchImpl,
      onError
    });

    const res = await transport.sendBatch([{ eventId: "e1" }]);
    expect(res.ok).toBe(false);
    expect(res.retryable).toBe(true);
    expect(res.attempts).toBe(2);
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
