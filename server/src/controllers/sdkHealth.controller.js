import { asyncHandler } from "../utils/asyncHandler.js";
import {
  getSdkHealthOverview,
  listSdkInstances,
  getSdkInstanceById
} from "../services/sdkHealth.service.js";

export const sdkHealthOverview = asyncHandler(async (req, res) => {
  const data = await getSdkHealthOverview(req.project._id);
  return res.status(200).json({ success: true, data });
});

export const sdkHealthInstances = asyncHandler(async (req, res) => {
  const data = await listSdkInstances(req.project._id, req.query);
  return res.status(200).json({ success: true, data });
});

export const sdkHealthInstanceDetail = asyncHandler(async (req, res) => {
  const data = await getSdkInstanceById(req.project._id, req.params.instanceId);
  return res.status(200).json({ success: true, data });
});
