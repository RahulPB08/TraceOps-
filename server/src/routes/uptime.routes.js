import { Router } from "express";
import rateLimit from "express-rate-limit";
import { env } from "../config/env.js";
import { requireAuth } from "../middlewares/auth.js";
import { requireProjectOwner } from "../middlewares/projectOwnership.js";
import { validate } from "../middlewares/validate.js";
import { projectIdParamSchema } from "../validators/project.validator.js";
import {
  monitorIdParamSchema,
  createMonitorSchema,
  updateMonitorSchema,
  monitorStatusSchema,
  monitorListQuerySchema,
  uptimeRangeQuerySchema,
  monitorChecksQuerySchema
} from "../validators/uptime.validator.js";
import {
  uptimeOverview,
  uptimeListMonitors,
  uptimeCreateMonitor,
  uptimeGetMonitor,
  uptimeUpdateMonitor,
  uptimeSetMonitorStatus,
  uptimeDeleteMonitor,
  uptimeManualCheck,
  uptimeMonitorChecks,
  uptimeMonitorTimeseries,
  uptimeMonitorOutages
} from "../controllers/uptime.controller.js";

const router = Router({ mergeParams: true });

const manualCheckLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.NODE_ENV === "test" ? 100 : 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: "RATE_LIMIT_EXCEEDED",
      message: "Manual check rate limit exceeded. Please wait before retrying."
    }
  }
});

router.use(requireAuth);

router.get(
  "/uptime/overview",
  validate({ params: projectIdParamSchema, query: uptimeRangeQuerySchema }),
  requireProjectOwner,
  uptimeOverview
);

router.get(
  "/uptime/monitors",
  validate({ params: projectIdParamSchema, query: monitorListQuerySchema }),
  requireProjectOwner,
  uptimeListMonitors
);

router.post(
  "/uptime/monitors",
  validate({ params: projectIdParamSchema, body: createMonitorSchema }),
  requireProjectOwner,
  uptimeCreateMonitor
);

router.get(
  "/uptime/monitors/:monitorId",
  validate({ params: monitorIdParamSchema, query: uptimeRangeQuerySchema }),
  requireProjectOwner,
  uptimeGetMonitor
);

router.patch(
  "/uptime/monitors/:monitorId",
  validate({ params: monitorIdParamSchema, body: updateMonitorSchema }),
  requireProjectOwner,
  uptimeUpdateMonitor
);

router.patch(
  "/uptime/monitors/:monitorId/status",
  validate({ params: monitorIdParamSchema, body: monitorStatusSchema }),
  requireProjectOwner,
  uptimeSetMonitorStatus
);

router.delete(
  "/uptime/monitors/:monitorId",
  validate({ params: monitorIdParamSchema }),
  requireProjectOwner,
  uptimeDeleteMonitor
);

router.post(
  "/uptime/monitors/:monitorId/check",
  manualCheckLimiter,
  validate({ params: monitorIdParamSchema }),
  requireProjectOwner,
  uptimeManualCheck
);

router.get(
  "/uptime/monitors/:monitorId/checks",
  validate({ params: monitorIdParamSchema, query: monitorChecksQuerySchema }),
  requireProjectOwner,
  uptimeMonitorChecks
);

router.get(
  "/uptime/monitors/:monitorId/timeseries",
  validate({ params: monitorIdParamSchema, query: uptimeRangeQuerySchema }),
  requireProjectOwner,
  uptimeMonitorTimeseries
);

router.get(
  "/uptime/monitors/:monitorId/outages",
  validate({ params: monitorIdParamSchema, query: uptimeRangeQuerySchema }),
  requireProjectOwner,
  uptimeMonitorOutages
);

export default router;
