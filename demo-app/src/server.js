import dotenv from "dotenv";
import express from "express";
import { createTraceOps } from "@traceops/sdk";

dotenv.config();

const PORT = Number(process.env.PORT || 5001);
const API_KEY = process.env.TRACEOPS_API_KEY || "";
const ENDPOINT = process.env.TRACEOPS_ENDPOINT || "http://localhost:4000/api/v1/ingest";
const SERVICE_NAME = process.env.TRACEOPS_SERVICE_NAME || "demo-store-api";

const app = express();
app.use(express.json());

const monitor = API_KEY
  ? createTraceOps({
      apiKey: API_KEY,
      serviceName: SERVICE_NAME,
      endpoint: ENDPOINT,
      batchSize: 10,
      flushInterval: 3000,
      ignorePaths: ["/health"],
      onError: (err) => {
        // Keep demo logs concise without exposing keys or full payloads.
        process.stderr.write(`[traceops-demo] ${err.message}\n`);
      }
    })
  : null;

if (monitor) {
  app.use(monitor.middleware);
} else {
  process.stderr.write(
    "[traceops-demo] TRACEOPS_API_KEY is not set; running without monitoring export.\n"
  );
}

const PRODUCTS = [
  { id: "101", name: "Wireless Keyboard", price: 79.99, stock: 24 },
  { id: "102", name: "USB-C Dock", price: 129.0, stock: 12 },
  { id: "103", name: "Ergonomic Mouse", price: 59.5, stock: 38 }
];

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: SERVICE_NAME });
});

app.get("/api/products", (_req, res) => {
  res.json({ products: PRODUCTS });
});

app.get("/api/products/:id", (req, res) => {
  const product = PRODUCTS.find((item) => item.id === req.params.id);
  if (!product) {
    return res.status(404).json({ error: "Product not found" });
  }
  return res.json({ product });
});

app.post("/api/orders", (req, res) => {
  const { productId, quantity } = req.body || {};
  const product = PRODUCTS.find((item) => item.id === String(productId));

  if (!product || !Number.isInteger(quantity) || quantity <= 0) {
    return res
      .status(400)
      .json({ error: "Valid productId and positive integer quantity required" });
  }

  return res.status(201).json({
    orderId: `ord_${Date.now()}`,
    productId: product.id,
    quantity,
    total: Number((product.price * quantity).toFixed(2))
  });
});

app.get("/api/slow", async (_req, res) => {
  const waitMs = 350 + Math.floor(Math.random() * 550);
  await delay(waitMs);
  res.json({ message: "Slow endpoint completed", simulatedDelayMs: waitMs });
});

app.get("/api/failure", (_req, res) => {
  res.status(500).json({ error: "Simulated internal server error for demo monitoring" });
});

const server = app.listen(PORT, () => {
  process.stdout.write(
    `TraceOps demo app (${SERVICE_NAME}) listening on http://localhost:${PORT}\n`
  );
});

async function shutdown() {
  server.close(async () => {
    if (monitor) {
      const stats = await monitor.shutdown();
      process.stdout.write(
        `[traceops-demo] SDK shutdown complete (sent=${stats.sent}, dropped=${stats.dropped})\n`
      );
    }
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
