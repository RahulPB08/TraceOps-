import { Router } from "express";
import { getDatabaseStatus } from "../config/db.js";
import { sendSuccess } from "../utils/response.js";

const router = Router();

function buildHealthPayload() {
  const database = getDatabaseStatus();
  const isHealthy = database === "connected";
  return {
    isHealthy,
    body: {
      status: isHealthy ? "ok" : "degraded",
      service: "traceops-server",
      database,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString()
    }
  };
}

router.get("/", (_req, res) => {
  const { isHealthy, body } = buildHealthPayload();
  if (isHealthy) {
    return sendSuccess(res, body);
  }
  return res.status(503).json({
    success: false,
    data: body
  });
});

router.get("/live", (_req, res) => {
  sendSuccess(res, {
    status: "alive",
    service: "traceops-server",
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

router.get("/ready", (_req, res) => {
  const dbStatus = getDatabaseStatus();
  const ready = dbStatus === "connected";
  return res.status(ready ? 200 : 503).json({
    success: ready,
    data: {
      status: ready ? "ready" : "not_ready",
      service: "traceops-server",
      database: dbStatus,
      timestamp: new Date().toISOString()
    }
  });
});

export default router;
