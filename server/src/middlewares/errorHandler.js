import { logger } from "../config/logger.js";
import { AppError } from "../utils/AppError.js";
import { sendError } from "../utils/response.js";

export function notFoundHandler(req, _res, next) {
  next(new AppError(404, "NOT_FOUND", `Route ${req.method} ${req.originalUrl} not found`));
}

const DB_UNAVAILABLE_ERROR_NAMES = new Set([
  "MongooseServerSelectionError",
  "MongoNetworkError",
  "MongoNetworkTimeoutError",
  "MongoNotConnectedError",
  "MongoServerSelectionError",
  "MongoTopologyClosedError"
]);

function isDatabaseUnavailableError(err) {
  if (!err) {
    return false;
  }
  if (DB_UNAVAILABLE_ERROR_NAMES.has(err.name)) {
    return true;
  }
  if (
    err.name === "MongooseError" &&
    typeof err.message === "string" &&
    /buffering timed out|client must be connected|connection.*closed/i.test(err.message)
  ) {
    return true;
  }
  return false;
}

export function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    return sendError(res, err.statusCode, err.code, err.message, err.details);
  }

  if (isDatabaseUnavailableError(err)) {
    logger.error(
      {
        errName: err?.name,
        errMessage: err?.message,
        method: req.method,
        path: req.originalUrl
      },
      "Database unavailable"
    );
    return sendError(
      res,
      503,
      "DATABASE_UNAVAILABLE",
      "Database is temporarily unavailable. Please try again later."
    );
  }

  // Handle malformed JSON request bodies cleanly instead of returning a 500 error.
  if (err?.type === "entity.parse.failed") {
    return sendError(res, 400, "INVALID_JSON", "Malformed JSON request body");
  }

  if (err?.type === "entity.too.large") {
    return sendError(
      res,
      413,
      "PAYLOAD_TOO_LARGE",
      "Request payload exceeds the allowed size limit"
    );
  }

  logger.error(
    {
      errName: err?.name,
      errMessage: err?.message,
      method: req.method,
      path: req.originalUrl
    },
    "Unhandled server error"
  );

  return sendError(res, 500, "INTERNAL_SERVER_ERROR", "An unexpected error occurred");
}
