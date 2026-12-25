import {
  getDependencyGraph,
  getServiceDetails,
  getDependencyDetails
} from "../services/dependency.service.js";
import { sendSuccess } from "../utils/response.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const graph = asyncHandler(async (req, res) => {
  const data = await getDependencyGraph(req.project._id, req.query);
  sendSuccess(res, data, 200);
});

export const serviceDetails = asyncHandler(async (req, res) => {
  const data = await getServiceDetails(req.project._id, req.params.serviceName, req.query);
  sendSuccess(res, data, 200);
});

export const dependencyDetails = asyncHandler(async (req, res) => {
  const data = await getDependencyDetails(req.project._id, req.query);
  sendSuccess(res, data, 200);
});
