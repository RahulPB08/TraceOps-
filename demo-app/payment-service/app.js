import express from "express";
import { createServiceMonitor } from "../shared/monitoring.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createPaymentApp({ monitorOptions = {} } = {}) {
  const app = express();
  app.use(express.json());

  const monitor = createServiceMonitor({
    serviceName: "payment-service",
    ...monitorOptions
  });

  app.use(monitor.middleware);

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "payment-service" });
  });

  // Simulated payment charge only — never processes real payment data.
  app.post("/api/payments/charge", async (req, res) => {
    const { amount = 0, delayMs = 50, fail = false } = req.body || {};
    const boundedDelay = Math.min(Math.max(Number(delayMs) || 0, 0), 3000);

    if (boundedDelay > 0) {
      await sleep(boundedDelay);
    }

    if (fail) {
      return res.status(500).json({ error: "Simulated payment processing failure" });
    }

    return res.status(200).json({
      ok: true,
      transactionId: `sim_txn_${Date.now()}`,
      amount: Number(amount) || 0
    });
  });

  return { app, monitor };
}
