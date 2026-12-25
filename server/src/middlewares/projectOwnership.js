import { Project } from "../models/Project.js";
import { AppError } from "../utils/AppError.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const requireProjectOwner = asyncHandler(async (req, _res, next) => {
  const { projectId } = req.params;
  const project = await Project.findById(projectId);

  if (!project) {
    throw new AppError(404, "PROJECT_NOT_FOUND", "Project not found");
  }

  if (project.ownerId.toString() !== req.user.id) {
    throw new AppError(403, "FORBIDDEN", "You do not have access to this project");
  }

  req.project = project;
  next();
});
