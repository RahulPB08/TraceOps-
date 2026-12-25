import {
  listIncidents,
  getIncidentOverview,
  getIncidentById,
  serializeIncident
} from "../services/incident.service.js";
import {
  acknowledgeIncident,
  resolveIncidentManually
} from "../services/incidentLifecycle.service.js";
import { sendSuccess } from "../utils/response.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const list = asyncHandler(async (req, res) => {
  const data = await listIncidents(req.project._id, req.query);
  sendSuccess(res, data, 200);
});

export const overview = asyncHandler(async (req, res) => {
  const data = await getIncidentOverview(req.project._id, req.query.range);
  sendSuccess(res, data, 200);
});

export const getOne = asyncHandler(async (req, res) => {
  const data = await getIncidentById(req.project._id, req.params.incidentId);
  sendSuccess(res, data, 200);
});

export const acknowledge = asyncHandler(async (req, res) => {
  const incident = await acknowledgeIncident(req.project._id, req.params.incidentId, req.user.id);
  sendSuccess(res, { incident: serializeIncident(incident) }, 200);
});

export const resolve = asyncHandler(async (req, res) => {
  const incident = await resolveIncidentManually(
    req.project._id,
    req.params.incidentId,
    req.user.id,
    req.body?.reason
  );
  sendSuccess(res, { incident: serializeIncident(incident) }, 200);
});
