import { Project } from "../models/Project.js";
import { hashApiKey, verifyApiKeyHash } from "../utils/apiKey.js";
import { AppError } from "../utils/AppError.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const requireApiKey = asyncHandler(async (req, _res, next) => {
  const rawKey = req.headers["x-api-key"];

  if (typeof rawKey !== "string" || !rawKey.trim()) {
    throw new AppError(401, "INVALID_API_KEY", "A valid x-api-key header is required");
  }

  const trimmedKey = rawKey.trim();
  const keyHash = hashApiKey(trimmedKey);
  const project = await Project.findOne({ apiKeyHash: keyHash }).select("+apiKeyHash");

  if (!project || !verifyApiKeyHash(trimmedKey, project.apiKeyHash)) {
    throw new AppError(401, "INVALID_API_KEY", "Invalid or revoked API key");
  }

  req.project = project;
  next();
});
