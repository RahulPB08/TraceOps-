import {
  getOverviewMetrics,
  getTimeseriesMetrics,
  getEndpointAnalytics,
  getErrorGroups,
  listRequests,
  getRequestById,
  listTraces,
  getTraceById
} from "../services/analytics.service.js";
import { sendSuccess } from "../utils/response.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const overview = asyncHandler(async (req, res) => {
  const data = await getOverviewMetrics(req.project._id, req.query);
  sendSuccess(res, data, 200);
});

export const timeseries = asyncHandler(async (req, res) => {
  const data = await getTimeseriesMetrics(req.project._id, req.query);
  sendSuccess(res, data, 200);
});

export const endpoints = asyncHandler(async (req, res) => {
  const data = await getEndpointAnalytics(req.project._id, req.query);
  sendSuccess(res, data, 200);
});

export const errors = asyncHandler(async (req, res) => {
  const data = await getErrorGroups(req.project._id, req.query);
  sendSuccess(res, data, 200);
});

export const requests = asyncHandler(async (req, res) => {
  const data = await listRequests(req.project._id, req.query);
  sendSuccess(res, data, 200);
});

export const requestDetail = asyncHandler(async (req, res) => {
  const data = await getRequestById(req.project._id, req.params.requestId);
  sendSuccess(res, data, 200);
});

export const traces = asyncHandler(async (req, res) => {
  const data = await listTraces(req.project._id, req.query);
  sendSuccess(res, data, 200);
});

export const traceDetail = asyncHandler(async (req, res) => {
  const data = await getTraceById(req.project._id, req.params.traceId);
  sendSuccess(res, data, 200);
});
