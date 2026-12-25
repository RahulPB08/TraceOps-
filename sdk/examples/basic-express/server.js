import express from "express";
import { createTraceOps } from "@traceops/sdk";

const app = express();
const port = Number(process.env.PORT || 3030);

const traceops = createTraceOps({
  endpoint: process.env.TRACEOPS_ENDPOINT || "http://localhost:4000/api/v1/ingest",
  apiKey: process.env.TRACEOPS_API_KEY,
  serviceName: process.env.TRACEOPS_SERVICE_NAME || "basic-express-example",
  enabled: Boolean(process.env.TRACEOPS_API_KEY),
  ignorePaths: ["/health"]
});

app.use(traceops.middleware);
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok", sdkVersion: traceops.sdkVersion });
});

app.get("/success", (_req, res) => {
  res.json({ ok: true });
});

app.get("/slow", (_req, res) => {
  setTimeout(() => res.json({ ok: true, delayedMs: 300 }), 300);
});

app.get("/error", (_req, res) => {
  res.status(500).json({ error: "Simulated server failure" });
});

const server = app.listen(port, () => {
  console.log(`Example service listening on http://localhost:${port}`);
});

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  server.close(async () => {
    await traceops.shutdown();
    process.exit(0);
  });
}

process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
