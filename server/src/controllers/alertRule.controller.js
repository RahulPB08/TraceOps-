import {
  listAlertRules,
  createAlertRule,
  getAlertRule,
  updateAlertRule,
  setAlertRuleStatus,
  deleteAlertRule
} from "../services/alertRule.service.js";
import { previewAlertRule } from "../services/ruleEvaluation.service.js";
import { sendSuccess } from "../utils/response.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const list = asyncHandler(async (req, res) => {
  const data = await listAlertRules(req.project._id, req.query);
  sendSuccess(res, data, 200);
});

export const create = asyncHandler(async (req, res) => {
  const rule = await createAlertRule(req.project._id, req.user.id, req.body);
  sendSuccess(res, { rule }, 201);
});

export const getOne = asyncHandler(async (req, res) => {
  const rule = await getAlertRule(req.project._id, req.params.ruleId);
  sendSuccess(res, { rule }, 200);
});

export const update = asyncHandler(async (req, res) => {
  const rule = await updateAlertRule(req.project._id, req.params.ruleId, req.user.id, req.body);
  sendSuccess(res, { rule }, 200);
});

export const toggleStatus = asyncHandler(async (req, res) => {
  const rule = await setAlertRuleStatus(
    req.project._id,
    req.params.ruleId,
    req.user.id,
    req.body.enabled
  );
  sendSuccess(res, { rule }, 200);
});

export const remove = asyncHandler(async (req, res) => {
  const data = await deleteAlertRule(req.project._id, req.params.ruleId, req.user.id);
  sendSuccess(res, data, 200);
});

export const preview = asyncHandler(async (req, res) => {
  const result = await previewAlertRule(req.project._id, req.body);
  sendSuccess(res, result, 200);
});
