import { User } from "../models/User.js";
import { AppError } from "../utils/AppError.js";
import { verifyAccessToken } from "../utils/jwt.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const requireAuth = asyncHandler(async (req, _res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication token is required");
  }

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication token is required");
  }

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    throw new AppError(401, "UNAUTHORIZED", "Invalid or expired authentication token");
  }

  const user = await User.findById(payload.sub).select("name email").lean();
  if (!user) {
    throw new AppError(401, "UNAUTHORIZED", "Authenticated user no longer exists");
  }

  req.user = {
    id: user._id.toString(),
    name: user.name,
    email: user.email
  };

  next();
});
