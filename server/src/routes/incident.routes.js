import { Router } from "express";
import {
  list,
  overview,
  getOne,
  acknowledge,
  resolve
} from "../controllers/incident.controller.js";
import { requireAuth } from "../middlewares/auth.js";
import { requireProjectOwner } from "../middlewares/projectOwnership.js";
import { validate } from "../middlewares/validate.js";
import { projectIdParamSchema } from "../validators/project.validator.js";
import {
  incidentIdParamSchema,
  listIncidentsQuerySchema,
  incidentOverviewQuerySchema,
  resolveIncidentSchema
} from "../validators/incident.validator.js";

const router = Router({ mergeParams: true });

router.use(requireAuth);

router.get(
  "/incidents/overview",
  validate({ params: projectIdParamSchema, query: incidentOverviewQuerySchema }),
  requireProjectOwner,
  overview
);

router.get(
  "/incidents",
  validate({ params: projectIdParamSchema, query: listIncidentsQuerySchema }),
  requireProjectOwner,
  list
);

router.get(
  "/incidents/:incidentId",
  validate({ params: incidentIdParamSchema }),
  requireProjectOwner,
  getOne
);

router.post(
  "/incidents/:incidentId/acknowledge",
  validate({ params: incidentIdParamSchema }),
  requireProjectOwner,
  acknowledge
);

router.post(
  "/incidents/:incidentId/resolve",
  validate({ params: incidentIdParamSchema, body: resolveIncidentSchema }),
  requireProjectOwner,
  resolve
);

export default router;
