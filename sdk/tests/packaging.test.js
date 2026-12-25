import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import { createTraceOps, SDK_VERSION } from "../src/index.js";

describe("SDK packaging & public API contract", () => {
  it("derives SDK_VERSION dynamically from package.json", () => {
    const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    expect(SDK_VERSION).toBe(pkg.version);
  });

  it("supports enabled: false as a safe no-op without required API key or endpoint", async () => {
    const monitor = createTraceOps({ enabled: false });
    expect(monitor.enabled).toBe(false);

    const next = vi.fn();
    monitor.middleware({}, {}, next);
    expect(next).toHaveBeenCalledTimes(1);

    expect(await monitor.flush()).toEqual({ sent: 0, dropped: 0 });
    expect(await monitor.reportHealth()).toEqual({ ok: false, skipped: true });
    expect(monitor.getStats().eventsCollected).toBe(0);
    await monitor.shutdown();
  });

  it("keeps multiple SDK instances completely isolated and shutdown() idempotent", async () => {
    const fetchA = vi.fn().mockResolvedValue({
      ok: true,
      status: 202,
      json: async () => ({ data: { accepted: 1, duplicates: 0, total: 1 } })
    });
    const fetchB = vi.fn().mockResolvedValue({
      ok: true,
      status: 202,
      json: async () => ({ data: { accepted: 1, duplicates: 0, total: 1 } })
    });

    const a = createTraceOps({
      apiKey: "to_live_a",
      serviceName: "svc-a",
      endpoint: "http://traceops.test/api/v1/ingest",
      flushIntervalMs: 60000,
      diagnostics: { enabled: false },
      fetchImpl: fetchA
    });
    const b = createTraceOps({
      apiKey: "to_live_b",
      serviceName: "svc-b",
      endpoint: "http://traceops.test/api/v1/ingest",
      flushIntervalMs: 60000,
      diagnostics: { enabled: false },
      fetchImpl: fetchB
    });

    expect(a.instanceId).not.toBe(b.instanceId);

    const firstShutdown = a.shutdown();
    const secondShutdown = a.shutdown();
    expect(firstShutdown).toBe(secondShutdown);
    await firstShutdown;

    expect(b.enabled).toBe(true);
    await b.shutdown();
  });
});
