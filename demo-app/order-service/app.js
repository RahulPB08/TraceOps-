import express from "express";
import { createServiceMonitor } from "../shared/monitoring.js";

async function postJson(tracedFetch, url, body, timeoutMs) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await tracedFetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    const payload = await response.json();
    return { ok: response.ok, status: response.status, payload };
  } finally {
    clearTimeout(timeoutId);
  }
}

export function createOrderApp({
  inventoryServiceUrl = process.env.INVENTORY_SERVICE_URL || "http://localhost:5003",
  paymentServiceUrl = process.env.PAYMENT_SERVICE_URL || "http://localhost:5004",
  downstreamTimeoutMs = Number(process.env.DOWNSTREAM_TIMEOUT_MS || 2000),
  monitorOptions = {}
} = {}) {
  const app = express();
  app.use(express.json());

  const monitor = createServiceMonitor({
    serviceName: "order-service",
    allowedTraceOrigins: [new URL(inventoryServiceUrl).origin, new URL(paymentServiceUrl).origin],
    ...monitorOptions
  });

  app.use(monitor.middleware);

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "order-service" });
  });

  app.post("/api/orders", async (req, res) => {
    const {
      productId = "P101",
      quantity = 1,
      amount = 49.99,
      scenario = "success",
      parallel = false
    } = req.body || {};

    if (!productId || !Number.isInteger(quantity) || quantity <= 0) {
      return res.status(400).json({ error: "productId and positive quantity are required" });
    }

    const inventoryPayload = {
      productId,
      quantity,
      delayMs: scenario === "slow-inventory" ? 450 : scenario === "timeout" ? 1200 : 40,
      fail: scenario === "inventory-fail"
    };

    const paymentPayload = {
      amount,
      delayMs: 60,
      fail: scenario === "payment-fail"
    };

    const effectiveTimeout = scenario === "timeout" ? 150 : downstreamTimeoutMs;

    try {
      let inventoryResult;
      let paymentResult;

      if (parallel) {
        // Independent read/authorization demo mode executes both downstream calls concurrently.
        [inventoryResult, paymentResult] = await Promise.all([
          postJson(
            monitor.tracedFetch,
            `${inventoryServiceUrl}/api/inventory/check`,
            inventoryPayload,
            effectiveTimeout
          ),
          postJson(
            monitor.tracedFetch,
            `${paymentServiceUrl}/api/payments/charge`,
            paymentPayload,
            effectiveTimeout
          )
        ]);
      } else {
        inventoryResult = await postJson(
          monitor.tracedFetch,
          `${inventoryServiceUrl}/api/inventory/check`,
          inventoryPayload,
          effectiveTimeout
        );
        if (!inventoryResult.ok) {
          return res.status(502).json({
            error: "Inventory validation failed",
            downstreamStatus: inventoryResult.status
          });
        }

        paymentResult = await postJson(
          monitor.tracedFetch,
          `${paymentServiceUrl}/api/payments/charge`,
          paymentPayload,
          effectiveTimeout
        );
      }

      if (!inventoryResult.ok) {
        return res.status(502).json({
          error: "Inventory validation failed",
          downstreamStatus: inventoryResult.status
        });
      }

      if (!paymentResult.ok) {
        return res.status(502).json({
          error: "Payment processing failed",
          downstreamStatus: paymentResult.status
        });
      }

      return res.status(201).json({
        orderId: `ord_${Date.now()}`,
        productId,
        quantity,
        mode: parallel ? "parallel" : "sequential",
        status: "confirmed"
      });
    } catch (err) {
      if (err?.name === "AbortError") {
        return res.status(504).json({ error: "Downstream service timed out" });
      }
      return res.status(502).json({ error: "Downstream service unavailable" });
    }
  });

  return { app, monitor };
}
