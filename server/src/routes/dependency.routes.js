import { Router } from "express";
import { graph, serviceDetails, dependencyDetails } from "../controllers/dependency.controller.js";
import { requireAuth } from "../middlewares/auth.js";
import { requireProjectOwner } from "../middlewares/projectOwnership.js";
import { validate } from "../middlewares/validate.js";
import { projectIdParamSchema } from "../validators/project.validator.js";
import {
  dependencyGraphQuerySchema,
  dependencyDetailsQuerySchema,
  serviceNameParamSchema,
  serviceDetailQuerySchema
} from "../validators/dependency.validator.js";

const router = Router({ mergeParams: true });

router.use(requireAuth);

router.get(
  "/dependencies/details",
  validate({ params: projectIdParamSchema, query: dependencyDetailsQuerySchema }),
  requireProjectOwner,
  dependencyDetails
);

router.get(
  "/dependencies",
  validate({ params: projectIdParamSchema, query: dependencyGraphQuerySchema }),
  requireProjectOwner,
  graph
);

router.get(
  "/services/:serviceName",
  validate({ params: serviceNameParamSchema, query: serviceDetailQuerySchema }),
  requireProjectOwner,
  serviceDetails
);

export default router;
