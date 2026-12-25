import { describe, it, expect, afterEach } from "vitest";
import http from "node:http";
import { createTraceOps } from "../src/index.js";
import { INTERNAL_HEADER_NAME } from "../src/transport.js";

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ url: `http://127.0.0.1:${addr.port}`, port: addr.port });
    });
  });
}

function closeServer(server) {
  return new Promise((resolve) => {
    if (!server || !server.listening) return resolve();
    server.close(() => resolve());
  });
}

function createMonitoredAppServer(monitor) {
  return http.createServer((req, res) => {
    monitor.middleware(req, res, () => {
      if (req.url === "/ok") {
        req.route = { path: "/ok" };
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ ok: true }));
        return;
      }

      if (req.url === "/slow") {
        req.route = { path: "/slow" };
        setTimeout(() => {
          res.statusCode = 200;
          res.end("slow-done");
        }, 80);
        return;
      }

      if (req.url === "/fail") {
        req.route = { path: "/fail" };
        res.statusCode = 500;
        res.end("boom");
        return;
      }

      if (req.url === "/hang") {
        req.route = { path: "/hang" };
        // Intentionally never ends so client can abort mid-flight.
        return;
      }

      res.statusCode = 404;
      res.end("not found");
    });
  });
}

describe("SDK end-to-end reliability", () => {
  const servers = [];
  const monitors = [];

  afterEach(async () => {
    while (monitors.length) {
      await monitors.pop().shutdown();
    }
    while (servers.length) {
      await closeServer(servers.pop());
    }
  });

  it("delivers real ok, slow, and failing HTTP events to a live ingestion endpoint", async () => {
    const received = [];
    const ingestHeaders = [];

    const ingestServer = http.createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        if (req.url === "/api/v1/ingest/sdk-health") {
          res.statusCode = 200;
          res.end(JSON.stringify({ success: true }));
          return;
        }
        ingestHeaders.push(req.headers);
        const parsed = JSON.parse(body);
        received.push(...parsed.events);
        res.statusCode = 202;
        res.end(JSON.stringify({ success: true }));
      });
    });
    servers.push(ingestServer);
    const ingest = await listen(ingestServer);

    const monitor = createTraceOps({
      apiKey: "to_live_e2e_key",
      serviceName: "e2e-service",
      endpoint: `${ingest.url}/api/v1/ingest`,
      batchSize: 10,
      flushInterval: 60000
    });
    monitors.push(monitor);

    const appServer = createMonitoredAppServer(monitor);
    servers.push(appServer);
    const app = await listen(appServer);

    const okRes = await fetch(`${app.url}/ok`);
    const slowRes = await fetch(`${app.url}/slow`);
    const failRes = await fetch(`${app.url}/fail`);
    expect(okRes.status).toBe(200);
    expect(slowRes.status).toBe(200);
    expect(failRes.status).toBe(500);

    await monitor.flush();

    expect(received).toHaveLength(3);
    expect(ingestHeaders[0]["x-api-key"]).toBe("to_live_e2e_key");
    expect(ingestHeaders[0][INTERNAL_HEADER_NAME]).toBe("1");

    const okEvt = received.find((e) => e.route === "/ok");
    const slowEvt = received.find((e) => e.route === "/slow");
    const failEvt = received.find((e) => e.route === "/fail");

    expect(okEvt.isError).toBe(false);
    expect(slowEvt.durationMs).toBeGreaterThanOrEqual(70);
    expect(failEvt.isError).toBe(true);
    expect(failEvt.statusCode).toBe(500);
  });

  it("keeps monitored app healthy and bounded when TraceOps backend is unavailable", async () => {
    const errors = [];
    // Reserve an unused port by listening then closing immediately.
    const tmp = http.createServer();
    const { url: deadUrl } = await listen(tmp);
    await closeServer(tmp);

    const monitor = createTraceOps({
      apiKey: "to_live_dead_backend",
      serviceName: "resilient-service",
      endpoint: `${deadUrl}/api/v1/ingest`,
      batchSize: 4,
      maxQueueSize: 4,
      flushInterval: 60000,
      maxRetries: 1,
      baseBackoffMs: 5,
      onError: (err) => errors.push(err.message)
    });
    monitors.push(monitor);

    const appServer = createMonitoredAppServer(monitor);
    servers.push(appServer);
    const app = await listen(appServer);

    // Send more requests than maxQueueSize while backend is unreachable.
    const results = [];
    for (let i = 0; i < 8; i += 1) {
      const res = await fetch(`${app.url}/ok`);
      results.push(res.status);
    }

    expect(results.every((code) => code === 200)).toBe(true);
    const stats = await monitor.shutdown();
    expect(stats.dropped).toBeGreaterThan(0);
    expect(stats.sent).toBe(0);
    expect(stats.queued).toBe(0);
    expect(errors.length).toBeGreaterThan(0);
  });

  it("records aborted requests cleanly when a client disconnects mid-response", async () => {
    const monitor = createTraceOps({
      apiKey: "to_live_abort_test",
      serviceName: "abort-service",
      endpoint: "http://127.0.0.1:9/api/v1/ingest",
      batchSize: 50,
      flushInterval: 60000
    });
    monitors.push(monitor);

    const appServer = createMonitoredAppServer(monitor);
    servers.push(appServer);
    const app = await listen(appServer);

    const controller = new AbortController();
    const reqPromise = fetch(`${app.url}/hang`, { signal: controller.signal }).catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 40));
    controller.abort();
    await reqPromise;
    await new Promise((resolve) => setTimeout(resolve, 60));

    const stats = monitor.getStats();
    expect(stats.queued).toBe(1);
    // Discard queued event so afterEach shutdown doesn't wait on retries.
    await monitor.shutdown({ maxDrainRounds: 0 });
  });

  it("respects request timeout without hanging shutdown or app requests", async () => {
    const ingestServer = http.createServer(() => {
      // Intentionally hang forever to trigger AbortController timeout.
    });
    servers.push(ingestServer);
    const ingest = await listen(ingestServer);

    const monitor = createTraceOps({
      apiKey: "to_live_timeout_test",
      serviceName: "timeout-service",
      endpoint: `${ingest.url}/api/v1/ingest`,
      batchSize: 10,
      flushInterval: 60000,
      requestTimeoutMs: 60,
      maxRetries: 0
    });
    monitors.push(monitor);

    const appServer = createMonitoredAppServer(monitor);
    servers.push(appServer);
    const app = await listen(appServer);

    const res = await fetch(`${app.url}/ok`);
    expect(res.status).toBe(200);

    const start = Date.now();
    const stats = await monitor.shutdown();
    const elapsed = Date.now() - start;

    expect(elapsed).toBeLessThan(1000);
    expect(stats.failedBatches).toBe(1);
    expect(stats.dropped).toBe(1);
  });
});
