import { Router } from "express";
import { getDatabaseStatus } from "../config/db.js";
import { sendSuccess } from "../utils/response.js";

const router = Router();

function buildHealthPayload() {
  return {
    status: "ok",
    service: "traceops-server",
    database: getDatabaseStatus(),
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  };
}

router.get("/", (_req, res) => {
  sendSuccess(res, buildHealthPayload());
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
