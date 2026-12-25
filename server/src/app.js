import express from "express";
import helmet from "helmet";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { env } from "./config/env.js";
import healthRoutes from "./routes/health.routes.js";
import authRoutes from "./routes/auth.routes.js";
import projectRoutes from "./routes/project.routes.js";
import analyticsRoutes from "./routes/analytics.routes.js";
import dependencyRoutes from "./routes/dependency.routes.js";
import alertRuleRoutes from "./routes/alertRule.routes.js";
import incidentRoutes from "./routes/incident.routes.js";
import sdkHealthRoutes from "./routes/sdkHealth.routes.js";
import uptimeRoutes from "./routes/uptime.routes.js";
import notificationRoutes from "./routes/notification.routes.js";
import realtimeRoutes from "./routes/realtime.routes.js";
import ingestRoutes from "./routes/ingest.routes.js";
import { notFoundHandler, errorHandler } from "./middlewares/errorHandler.js";
import { requireDatabaseConnected } from "./middlewares/requireDatabase.js";

const DEFAULT_JSON_LIMIT = "100kb";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  if (env.TRUST_PROXY === "true") {
    app.set("trust proxy", 1);
  }
  app.use(helmet());

  const allowedOrigins = env.CORS_ORIGIN.split(",").map((origin) => origin.trim());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true
    })
  );

  // Health checks stay outside the dashboard limiter so probes never consume user quota.
  app.use("/health", healthRoutes);

  // Mount ingestion before the global dashboard limiter and default 100kb parser.
  // Ingestion applies its own per-IP rate limits and body limit after API key auth.
  app.use("/api/v1/ingest", requireDatabaseConnected, ingestRoutes);

  app.use(
    rateLimit({
      windowMs: env.RATE_LIMIT_WINDOW_MS,
      max: env.RATE_LIMIT_MAX,
      standardHeaders: true,
      legacyHeaders: false,
      skip: (req) => /\/events\/stream$/.test(req.path),
      message: {
        success: false,
        error: {
          code: "RATE_LIMIT_EXCEEDED",
          message: "Too many requests. Please try again later."
        }
      }
    })
  );

  app.use(express.json({ limit: DEFAULT_JSON_LIMIT }));
  app.use("/api/v1/auth", requireDatabaseConnected, authRoutes);
  app.use("/api/v1/projects", requireDatabaseConnected, projectRoutes);
  app.use("/api/v1/projects/:projectId", requireDatabaseConnected, analyticsRoutes);
  app.use("/api/v1/projects/:projectId", requireDatabaseConnected, dependencyRoutes);
  app.use("/api/v1/projects/:projectId", requireDatabaseConnected, alertRuleRoutes);
  app.use("/api/v1/projects/:projectId", requireDatabaseConnected, incidentRoutes);
  app.use("/api/v1/projects/:projectId", requireDatabaseConnected, sdkHealthRoutes);
  app.use("/api/v1/projects/:projectId", requireDatabaseConnected, uptimeRoutes);
  app.use("/api/v1/projects/:projectId", requireDatabaseConnected, notificationRoutes);
  app.use("/api/v1/projects/:projectId", requireDatabaseConnected, realtimeRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
