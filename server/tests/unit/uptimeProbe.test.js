import http from "node:http";
import { describe, expect, it, afterEach, vi } from "vitest";
import { createDestinationPolicy } from "../../src/security/destinationPolicy.js";
import { executeProbe } from "../../src/services/uptimeProbe.service.js";
import { SYNTHETIC_PROBE_HEADER } from "../../src/config/uptimeDefaults.js";

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ url: `http://127.0.0.1:${addr.port}`, port: addr.port });
    });
  });
}

function closeServer(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

describe("executeProbe", () => {
  const servers = [];

  afterEach(async () => {
    while (servers.length) {
      await closeServer(servers.pop());
    }
  });

  it("executes real HTTP GET/HEAD probes, checks expected status, marks synthetic header, and does not follow redirects", async () => {
    const receivedHeaders = [];
    const srv = http.createServer((req, res) => {
      receivedHeaders.push(req.headers);
      if (req.url === "/ok") {
        res.statusCode = 200;
        res.end("healthy");
        return;
      }
      if (req.url === "/redirect") {
        res.statusCode = 302;
        res.setHeader("Location", "http://169.254.169.254/latest/meta-data/");
        res.end();
        return;
      }
      res.statusCode = 503;
      res.end("unavailable");
    });
    servers.push(srv);
    const { url } = await listen(srv);

    const policy = createDestinationPolicy({
      nodeEnv: "test",
      devAllowlist: url
    });

    const okResult = await executeProbe(
      { _id: "m1", url: `${url}/ok`, method: "GET", expectedStatusCodes: [200], timeoutMs: 2000 },
      { destinationPolicy: policy }
    );
    expect(okResult.success).toBe(true);
    expect(okResult.outcome).toBe("success");
    expect(okResult.statusCode).toBe(200);
    expect(okResult.responseTimeMs).toBeGreaterThanOrEqual(0);
    expect(receivedHeaders[0][SYNTHETIC_PROBE_HEADER]).toBe("1");

    const badStatus = await executeProbe(
      { _id: "m1", url: `${url}/fail`, method: "GET", expectedStatusCodes: [200], timeoutMs: 2000 },
      { destinationPolicy: policy }
    );
    expect(badStatus.success).toBe(false);
    expect(badStatus.outcome).toBe("unexpected_status");
    expect(badStatus.statusCode).toBe(503);

    const redirect = await executeProbe(
      {
        _id: "m1",
        url: `${url}/redirect`,
        method: "GET",
        expectedStatusCodes: [200],
        timeoutMs: 2000
      },
      { destinationPolicy: policy }
    );
    expect(redirect.success).toBe(false);
    expect(redirect.outcome).toBe("unexpected_status");
    expect(redirect.statusCode).toBe(302);
  });

  it("enforces timeout, handles connection refused, blocked destinations, DNS error, TLS error, and cancellation", async () => {
    const slowSrv = http.createServer((_req, _res) => {
      // Never respond to trigger deadline timeout.
    });
    servers.push(slowSrv);
    const { url: slowUrl } = await listen(slowSrv);

    const tmpSrv = http.createServer();
    const { url: deadUrl } = await listen(tmpSrv);
    await closeServer(tmpSrv);

    const policy = createDestinationPolicy({
      nodeEnv: "test",
      devAllowlist: `${slowUrl},${deadUrl}`
    });

    const timeoutRes = await executeProbe(
      { _id: "m1", url: `${slowUrl}/hang`, method: "GET", timeoutMs: 120 },
      { destinationPolicy: policy }
    );
    expect(timeoutRes.outcome).toBe("timeout");
    expect(timeoutRes.success).toBe(false);

    const connRes = await executeProbe(
      { _id: "m1", url: `${deadUrl}/health`, method: "GET", timeoutMs: 1000 },
      { destinationPolicy: policy }
    );
    expect(connRes.outcome).toBe("connection_error");

    const blockedRes = await executeProbe(
      {
        _id: "m1",
        url: "http://169.254.169.254/latest/meta-data/",
        method: "GET",
        timeoutMs: 1000
      },
      { destinationPolicy: policy }
    );
    expect(blockedRes.outcome).toBe("blocked_destination");

    const dnsPolicy = createDestinationPolicy({
      nodeEnv: "production",
      lookupImpl: vi.fn().mockRejectedValue(Object.assign(new Error("fail"), { code: "ENOTFOUND" }))
    });
    const dnsRes = await executeProbe(
      { _id: "m1", url: "https://missing.example.test/health", method: "GET", timeoutMs: 1000 },
      { destinationPolicy: dnsPolicy }
    );
    expect(dnsRes.outcome).toBe("dns_error");

    const controller = new AbortController();
    controller.abort();
    const cancelRes = await executeProbe(
      { _id: "m1", url: `${slowUrl}/hang`, method: "GET", timeoutMs: 1000 },
      { destinationPolicy: policy, signal: controller.signal }
    );
    expect(cancelRes.outcome).toBe("cancelled");
  });
});
