import express from "express";
import { createServiceMonitor } from "../shared/monitoring.js";

export function createGatewayApp({
  orderServiceUrl = process.env.ORDER_SERVICE_URL || "http://localhost:5002",
  requestTimeoutMs = Number(process.env.DOWNSTREAM_TIMEOUT_MS || 2500),
  monitorOptions = {}
} = {}) {
  const app = express();
  app.use(express.json());

  const monitor = createServiceMonitor({
    serviceName: "api-gateway",
    allowedTraceOrigins: [new URL(orderServiceUrl).origin],
    ...monitorOptions
  });

  app.use(monitor.middleware);

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "api-gateway" });
  });

  app.post("/api/checkout", async (req, res) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), requestTimeoutMs);

    try {
      const upstream = await monitor.tracedFetch(`${orderServiceUrl}/api/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req.body || {}),
        signal: controller.signal
      });
      const payload = await upstream.json();
      return res.status(upstream.status).json(payload);
    } catch (err) {
      if (err?.name === "AbortError") {
        return res.status(504).json({ error: "Order service timed out" });
      }
      return res.status(502).json({ error: "Order service unavailable" });
    } finally {
      clearTimeout(timeoutId);
    }
  });

  return { app, monitor };
}
