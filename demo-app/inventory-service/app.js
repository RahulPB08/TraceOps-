import express from "express";
import { createServiceMonitor } from "../shared/monitoring.js";

const STOCK = {
  P101: 42,
  P102: 18,
  P103: 75
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createInventoryApp({ monitorOptions = {} } = {}) {
  const app = express();
  app.use(express.json());

  const monitor = createServiceMonitor({
    serviceName: "inventory-service",
    ...monitorOptions
  });

  app.use(monitor.middleware);

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "inventory-service" });
  });

  app.post("/api/inventory/check", async (req, res) => {
    const { productId = "P101", quantity = 1, delayMs = 30, fail = false } = req.body || {};
    const boundedDelay = Math.min(Math.max(Number(delayMs) || 0, 0), 3000);

    if (boundedDelay > 0) {
      await sleep(boundedDelay);
    }

    if (fail) {
      return res.status(500).json({ error: "Simulated inventory service failure" });
    }

    const available = STOCK[productId] ?? 0;
    if (available < quantity) {
      return res.status(409).json({ error: "Insufficient stock", productId, available });
    }

    return res.status(200).json({ ok: true, productId, available });
  });

  return { app, monitor };
}
