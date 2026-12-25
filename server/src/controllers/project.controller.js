import {
  createProject,
  listProjectsByOwner,
  serializeProject,
  updateProject,
  deleteProject,
  rotateProjectApiKey
} from "../services/project.service.js";
import { sendSuccess } from "../utils/response.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const create = asyncHandler(async (req, res) => {
  const result = await createProject(req.user.id, req.body);
  sendSuccess(res, result, 201);
});

export const list = asyncHandler(async (req, res) => {
  const projects = await listProjectsByOwner(req.user.id);
  sendSuccess(res, { projects }, 200);
});

export const getOne = asyncHandler(async (req, res) => {
  sendSuccess(res, { project: serializeProject(req.project) }, 200);
});

export const update = asyncHandler(async (req, res) => {
  const project = await updateProject(req.project, req.body);
  sendSuccess(res, { project }, 200);
});

export const remove = asyncHandler(async (req, res) => {
  await deleteProject(req.project);
  sendSuccess(res, { deleted: true }, 200);
});

export const rotateKey = asyncHandler(async (req, res) => {
  const result = await rotateProjectApiKey(req.project);
  sendSuccess(res, result, 200);
});
