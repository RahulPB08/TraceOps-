import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import http from "node:http";
import { createGatewayApp } from "../gateway/app.js";
import { createOrderApp } from "../order-service/app.js";
import { createInventoryApp } from "../inventory-service/app.js";
import { createPaymentApp } from "../payment-service/app.js";

function listen(appOrServer) {
  const server =
    typeof appOrServer.listen === "function" && !(appOrServer instanceof http.Server)
      ? http.createServer(appOrServer)
      : appOrServer;
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function closeServer(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

describe("Multi-service distributed tracing E2E", () => {
  const collectedEvents = [];
  const servers = [];
  const monitors = [];
  let gatewayUrl = "";

  beforeAll(async () => {
    const ingestServer = http.createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        if (req.url === "/api/v1/ingest/sdk-health") {
          res.statusCode = 202;
          res.end(JSON.stringify({ success: true }));
          return;
        }
        const parsed = JSON.parse(body);
        collectedEvents.push(...parsed.events);
        res.statusCode = 202;
        res.end(JSON.stringify({ success: true }));
      });
    });
    const ingest = await listen(ingestServer);
    servers.push(ingest.server);

    const sharedMonitorOpts = {
      apiKey: "to_live_e2e_microservices",
      endpoint: `${ingest.url}/api/v1/ingest`,
      batchSize: 50,
      flushInterval: 60000
    };

    const inventory = createInventoryApp({ monitorOptions: sharedMonitorOpts });
    const invServer = await listen(inventory.app);
    servers.push(invServer.server);
    monitors.push(inventory.monitor);

    const payment = createPaymentApp({ monitorOptions: sharedMonitorOpts });
    const payServer = await listen(payment.app);
    servers.push(payServer.server);
    monitors.push(payment.monitor);

    const order = createOrderApp({
      inventoryServiceUrl: invServer.url,
      paymentServiceUrl: payServer.url,
      monitorOptions: sharedMonitorOpts
    });
    const ordServer = await listen(order.app);
    servers.push(ordServer.server);
    monitors.push(order.monitor);

    const gateway = createGatewayApp({
      orderServiceUrl: ordServer.url,
      monitorOptions: sharedMonitorOpts
    });
    const gwServer = await listen(gateway.app);
    servers.push(gwServer.server);
    monitors.push(gateway.monitor);
    gatewayUrl = gwServer.url;
  });

  beforeEach(() => {
    collectedEvents.length = 0;
  });

  afterAll(async () => {
    for (const monitor of monitors) {
      await monitor.shutdown();
    }
    for (const server of servers) {
      await closeServer(server);
    }
  });

  async function flushAll() {
    await Promise.all(monitors.map((m) => m.flush()));
  }

  it("propagates traceId and exact parent-child spans across all 4 services (sequential)", async () => {
    const res = await fetch(`${gatewayUrl}/api/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productId: "P101", quantity: 1, scenario: "success", parallel: false })
    });
    expect(res.status).toBe(201);
    await flushAll();

    expect(collectedEvents).toHaveLength(4);
    const traceIds = new Set(collectedEvents.map((e) => e.traceId));
    expect(traceIds.size).toBe(1);

    const spanIds = new Set(collectedEvents.map((e) => e.spanId));
    expect(spanIds.size).toBe(4);

    const byService = new Map(collectedEvents.map((e) => [e.serviceName, e]));
    const gw = byService.get("api-gateway");
    const ord = byService.get("order-service");
    const inv = byService.get("inventory-service");
    const pay = byService.get("payment-service");

    expect(gw.parentSpanId).toBeNull();
    expect(ord.parentSpanId).toBe(gw.spanId);
    expect(inv.parentSpanId).toBe(ord.spanId);
    expect(pay.parentSpanId).toBe(ord.spanId);
  });

  it("captures parallel downstream calls and slow inventory latency", async () => {
    const res = await fetch(`${gatewayUrl}/api/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        productId: "P102",
        quantity: 1,
        scenario: "slow-inventory",
        parallel: true
      })
    });
    expect(res.status).toBe(201);
    await flushAll();

    expect(collectedEvents).toHaveLength(4);
    const inv = collectedEvents.find((e) => e.serviceName === "inventory-service");
    expect(inv.durationMs).toBeGreaterThanOrEqual(400);
  });

  it("records failed downstream payment operations accurately under one trace", async () => {
    const res = await fetch(`${gatewayUrl}/api/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productId: "P103", quantity: 1, scenario: "payment-fail" })
    });
    expect(res.status).toBe(502);
    await flushAll();

    expect(collectedEvents).toHaveLength(4);
    expect(new Set(collectedEvents.map((e) => e.traceId)).size).toBe(1);

    const pay = collectedEvents.find((e) => e.serviceName === "payment-service");
    expect(pay.statusCode).toBe(500);
    expect(pay.isError).toBe(true);
  });

  it("isolates trace contexts across 5 concurrent checkout requests", async () => {
    const responses = await Promise.all(
      [1, 2, 3, 4, 5].map(() =>
        fetch(`${gatewayUrl}/api/checkout`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ productId: "P101", quantity: 1, parallel: true })
        })
      )
    );
    expect(responses.every((r) => r.status === 201)).toBe(true);
    await flushAll();

    expect(collectedEvents).toHaveLength(20);
    const byTrace = new Map();
    for (const evt of collectedEvents) {
      if (!byTrace.has(evt.traceId)) byTrace.set(evt.traceId, []);
      byTrace.get(evt.traceId).push(evt);
    }

    expect(byTrace.size).toBe(5);
    for (const spans of byTrace.values()) {
      expect(spans).toHaveLength(4);
      const gw = spans.find((s) => s.serviceName === "api-gateway");
      const ord = spans.find((s) => s.serviceName === "order-service");
      const inv = spans.find((s) => s.serviceName === "inventory-service");
      const pay = spans.find((s) => s.serviceName === "payment-service");
      expect(ord.parentSpanId).toBe(gw.spanId);
      expect(inv.parentSpanId).toBe(ord.spanId);
      expect(pay.parentSpanId).toBe(ord.spanId);
    }
  });
});
