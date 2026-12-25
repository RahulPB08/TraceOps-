import { asyncHandler } from "../utils/asyncHandler.js";
import {
  createMonitor,
  listMonitors,
  getMonitorById,
  updateMonitor,
  setMonitorStatus,
  deleteMonitor,
  runManualMonitorCheck
} from "../services/uptimeMonitor.service.js";
import {
  getUptimeOverview,
  getMonitorChecks,
  getMonitorTimeseries,
  getMonitorOutages
} from "../services/uptimeAnalytics.service.js";

export const uptimeOverview = asyncHandler(async (req, res) => {
  const data = await getUptimeOverview(req.project._id, req.query);
  return res.status(200).json({ success: true, data });
});

export const uptimeListMonitors = asyncHandler(async (req, res) => {
  const data = await listMonitors(req.project._id, req.query);
  return res.status(200).json({ success: true, data });
});

export const uptimeCreateMonitor = asyncHandler(async (req, res) => {
  const monitor = await createMonitor(req.project._id, req.user.id, req.body);
  return res.status(201).json({ success: true, data: { monitor } });
});

export const uptimeGetMonitor = asyncHandler(async (req, res) => {
  const data = await getMonitorById(req.project._id, req.params.monitorId, req.query);
  return res.status(200).json({ success: true, data });
});

export const uptimeUpdateMonitor = asyncHandler(async (req, res) => {
  const monitor = await updateMonitor(req.project._id, req.params.monitorId, req.user.id, req.body);
  return res.status(200).json({ success: true, data: { monitor } });
});

export const uptimeSetMonitorStatus = asyncHandler(async (req, res) => {
  const monitor = await setMonitorStatus(
    req.project._id,
    req.params.monitorId,
    req.user.id,
    req.body.enabled
  );
  return res.status(200).json({ success: true, data: { monitor } });
});

export const uptimeDeleteMonitor = asyncHandler(async (req, res) => {
  await deleteMonitor(req.project._id, req.params.monitorId, req.user.id);
  return res.status(200).json({ success: true, data: { deleted: true } });
});

export const uptimeManualCheck = asyncHandler(async (req, res) => {
  const data = await runManualMonitorCheck(req.project._id, req.params.monitorId);
  return res.status(200).json({ success: true, data });
});

export const uptimeMonitorChecks = asyncHandler(async (req, res) => {
  const data = await getMonitorChecks(req.project._id, req.params.monitorId, req.query);
  return res.status(200).json({ success: true, data });
});

export const uptimeMonitorTimeseries = asyncHandler(async (req, res) => {
  const data = await getMonitorTimeseries(req.project._id, req.params.monitorId, req.query);
  return res.status(200).json({ success: true, data });
});

export const uptimeMonitorOutages = asyncHandler(async (req, res) => {
  const data = await getMonitorOutages(req.project._id, req.params.monitorId, req.query);
  return res.status(200).json({ success: true, data });
});
