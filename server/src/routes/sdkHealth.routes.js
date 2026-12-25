import { Router } from "express";
import {
  sdkHealthOverview,
  sdkHealthInstances,
  sdkHealthInstanceDetail
} from "../controllers/sdkHealth.controller.js";
import { requireAuth } from "../middlewares/auth.js";
import { requireProjectOwner } from "../middlewares/projectOwnership.js";
import { validate } from "../middlewares/validate.js";
import { projectIdParamSchema } from "../validators/project.validator.js";
import {
  sdkInstanceListQuerySchema,
  sdkInstanceIdParamSchema
} from "../validators/sdkHealth.validator.js";

const router = Router({ mergeParams: true });

router.use(requireAuth);

router.get(
  "/sdk-health/overview",
  validate({ params: projectIdParamSchema }),
  requireProjectOwner,
  sdkHealthOverview
);

router.get(
  "/sdk-health/instances",
  validate({ params: projectIdParamSchema, query: sdkInstanceListQuerySchema }),
  requireProjectOwner,
  sdkHealthInstances
);

router.get(
  "/sdk-health/instances/:instanceId",
  validate({ params: sdkInstanceIdParamSchema }),
  requireProjectOwner,
  sdkHealthInstanceDetail
);

export default router;
