import { Router } from "express";
import express from "express";
import rateLimit from "express-rate-limit";
import { env } from "../config/env.js";
import { requireApiKey } from "../middlewares/apiKeyAuth.js";
import { validate } from "../middlewares/validate.js";
import { ingestBatchSchema } from "../validators/ingest.validator.js";
import { ingest } from "../controllers/ingest.controller.js";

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

router.post(
  "/",
  ingestLimiter,
  requireApiKey,
  express.json({ limit: env.INGEST_BODY_LIMIT }),
  validate({ body: ingestBatchSchema }),
  ingest
);

export default router;
