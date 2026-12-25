import { Router } from "express";
import express from "express";
import rateLimit from "express-rate-limit";
import { env } from "../config/env.js";
import { SDK_HEALTH_LIMITS } from "../config/sdkHealthDefaults.js";
import { requireApiKey } from "../middlewares/apiKeyAuth.js";
import { validate } from "../middlewares/validate.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ingestBatchSchema } from "../validators/ingest.validator.js";
import { sdkHealthIngestSchema } from "../validators/sdkHealth.validator.js";
import { ingest } from "../controllers/ingest.controller.js";
import { ingestSdkHealthSnapshot } from "../services/sdkHealthIngestion.service.js";

const router = Router();

const ingestLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.NODE_ENV === "test" ? 1000 : 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: "RATE_LIMIT_EXCEEDED",
      message: "Ingestion rate limit exceeded. Please retry later."
    }
  }
});

const sdkHealthLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.NODE_ENV === "test" ? 1000 : 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: "RATE_LIMIT_EXCEEDED",
      message: "SDK health ingestion rate limit exceeded. Please retry later."
    }
  }
});

router.post(
  "/",
  ingestLimiter,
  requireApiKey,
  express.json({ limit: env.INGEST_BODY_LIMIT }),
  validate({ body: ingestBatchSchema }),
  ingest
);

router.post(
  "/sdk-health",
  sdkHealthLimiter,
  requireApiKey,
  express.json({ limit: SDK_HEALTH_LIMITS.DIAGNOSTIC_BODY_LIMIT }),
  validate({ body: sdkHealthIngestSchema }),
  asyncHandler(async (req, res) => {
    const result = await ingestSdkHealthSnapshot(req.project._id, req.body);
    return res.status(202).json({
      success: true,
      data: result
    });
  })
);

export default router;
