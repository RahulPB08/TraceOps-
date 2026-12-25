import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { connectDatabase, disconnectDatabase } from "./config/db.js";
import { logger } from "./config/logger.js";
import { createIncidentScheduler } from "./schedulers/incident.scheduler.js";
import { createUptimeScheduler } from "./schedulers/uptime.scheduler.js";
import { createNotificationWorker } from "./workers/notification.worker.js";
import { sseConnectionManager } from "./realtime/connectionManager.js";

async function startServer() {
  await connectDatabase(env.MONGODB_URI);

  const incidentScheduler = createIncidentScheduler();
  const uptimeScheduler = createUptimeScheduler();
  const notificationWorker = createNotificationWorker();
  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, "TraceOps server started");
    // Start background evaluation only after MongoDB connection and HTTP server are ready.
    incidentScheduler.start();
    if (env.UPTIME_SCHEDULER_ENABLED !== "false") {
      uptimeScheduler.start();
    }
    if (env.NOTIFICATION_WORKER_ENABLED !== "false") {
      notificationWorker.start();
    }
  });

  const shutdown = async (signal) => {
    logger.info({ signal }, "Shutting down TraceOps server");
    sseConnectionManager.shutdown();
    await Promise.all([
      incidentScheduler.stop(),
      uptimeScheduler.stop(),
      notificationWorker.stop()
    ]);
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

startServer().catch((err) => {
  logger.fatal({ errName: err?.name, errMessage: err?.message }, "Failed to start server");
  process.exit(1);
});
