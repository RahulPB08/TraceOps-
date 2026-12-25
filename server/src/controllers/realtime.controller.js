import { asyncHandler } from "../utils/asyncHandler.js";
import { monitoringEvents } from "../realtime/eventDispatcher.js";
import { sseConnectionManager } from "../realtime/connectionManager.js";

// Ensure the global singleton dispatcher is attached once.
sseConnectionManager.attachDispatcher(monitoringEvents);

export const streamProjectEvents = asyncHandler(async (req, res) => {
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("X-Accel-Buffering", "no");

  const registration = sseConnectionManager.registerConnection({
    projectId: req.project._id,
    userId: req.user.id,
    response: res
  });

  if (!registration.ok) {
    return res.status(registration.status).json({
      success: false,
      error: {
        code: "SSE_CONNECTION_LIMIT",
        message: "Unable to open real-time event stream right now"
      }
    });
  }

  res.flushHeaders?.();

  req.on("close", () => {
    registration.cleanup();
  });
  req.on("error", () => {
    registration.cleanup();
  });
});
