import { logger } from "../config/logger.js";
import { AppError } from "../utils/AppError.js";
import { sendError } from "../utils/response.js";

export function notFoundHandler(req, _res, next) {
  next(new AppError(404, "NOT_FOUND", `Route ${req.method} ${req.originalUrl} not found`));
}

export function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    return sendError(res, err.statusCode, err.code, err.message, err.details);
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
