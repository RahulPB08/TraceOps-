import { Router } from "express";
import { getDatabaseStatus } from "../config/db.js";
import { sendSuccess } from "../utils/response.js";

const router = Router();

router.get("/", (_req, res) => {
  sendSuccess(res, {
    status: "ok",
    service: "traceops-server",
    database: getDatabaseStatus(),
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

export default router;
