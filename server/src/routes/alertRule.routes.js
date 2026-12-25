import { Router } from "express";
import rateLimit from "express-rate-limit";
import { env } from "../config/env.js";
import {
  list,
  create,
  getOne,
  update,
  toggleStatus,
  remove,
  preview
} from "../controllers/alertRule.controller.js";
import { requireAuth } from "../middlewares/auth.js";
import { requireProjectOwner } from "../middlewares/projectOwnership.js";
import { validate } from "../middlewares/validate.js";
import { projectIdParamSchema } from "../validators/project.validator.js";
import {
  ruleIdParamSchema,
  createAlertRuleSchema,
  updateAlertRuleSchema,
  toggleAlertRuleStatusSchema,
  previewAlertRuleSchema,
  listAlertRulesQuerySchema
} from "../validators/alertRule.validator.js";

const router = Router({ mergeParams: true });

const previewLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.NODE_ENV === "test" ? 1000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: "RATE_LIMIT_EXCEEDED",
      message: "Too many rule preview requests. Please try again shortly."
    }
  }
});

router.use(requireAuth);

router.post(
  "/alert-rules/preview",
  previewLimiter,
  validate({ params: projectIdParamSchema, body: previewAlertRuleSchema }),
  requireProjectOwner,
  preview
);

router.get(
  "/alert-rules",
  validate({ params: projectIdParamSchema, query: listAlertRulesQuerySchema }),
  requireProjectOwner,
  list
);

router.post(
  "/alert-rules",
  validate({ params: projectIdParamSchema, body: createAlertRuleSchema }),
  requireProjectOwner,
  create
);

router.get(
  "/alert-rules/:ruleId",
  validate({ params: ruleIdParamSchema }),
  requireProjectOwner,
  getOne
);

router.patch(
  "/alert-rules/:ruleId",
  validate({ params: ruleIdParamSchema, body: updateAlertRuleSchema }),
  requireProjectOwner,
  update
);

router.patch(
  "/alert-rules/:ruleId/status",
  validate({ params: ruleIdParamSchema, body: toggleAlertRuleStatusSchema }),
  requireProjectOwner,
  toggleStatus
);

router.delete(
  "/alert-rules/:ruleId",
  validate({ params: ruleIdParamSchema }),
  requireProjectOwner,
  remove
);

export default router;
