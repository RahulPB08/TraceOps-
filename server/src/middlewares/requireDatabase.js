import { getDatabaseStatus } from "../config/db.js";
import { sendError } from "../utils/response.js";

export function requireDatabaseConnected(_req, res, next) {
  if (getDatabaseStatus() !== "connected") {
    return sendError(
      res,
      503,
      "DATABASE_UNAVAILABLE",
      "Database is temporarily unavailable. Please try again later."
    );
  }
  return next();
}
