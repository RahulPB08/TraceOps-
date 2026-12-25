import { Router } from "express";
import {
  overview,
  timeseries,
  endpoints,
  errors,
  requests,
  requestDetail,
  traces,
  traceDetail
} from "../controllers/analytics.controller.js";
import { requireAuth } from "../middlewares/auth.js";
import { requireProjectOwner } from "../middlewares/projectOwnership.js";
import { validate } from "../middlewares/validate.js";
import { projectIdParamSchema } from "../validators/project.validator.js";
import {
  analyticsFilterQuerySchema,
  endpointAnalyticsQuerySchema,
  errorGroupsQuerySchema,
  requestListQuerySchema,
  requestDetailParamSchema,
  traceListQuerySchema,
  traceDetailParamSchema
} from "../validators/analytics.validator.js";

const router = Router({ mergeParams: true });

router.use(requireAuth);

router.get(
  "/overview",
  validate({ params: projectIdParamSchema, query: analyticsFilterQuerySchema }),
  requireProjectOwner,
  overview
);

router.get(
  "/timeseries",
  validate({ params: projectIdParamSchema, query: analyticsFilterQuerySchema }),
  requireProjectOwner,
  timeseries
);

router.get(
  "/endpoints",
  validate({ params: projectIdParamSchema, query: endpointAnalyticsQuerySchema }),
  requireProjectOwner,
  endpoints
);

router.get(
  "/errors",
  validate({ params: projectIdParamSchema, query: errorGroupsQuerySchema }),
  requireProjectOwner,
  errors
);

router.get(
  "/requests",
  validate({ params: projectIdParamSchema, query: requestListQuerySchema }),
  requireProjectOwner,
  requests
);

router.get(
  "/requests/:requestId",
  validate({ params: requestDetailParamSchema }),
  requireProjectOwner,
  requestDetail
);

router.get(
  "/traces",
  validate({ params: projectIdParamSchema, query: traceListQuerySchema }),
  requireProjectOwner,
  traces
);

router.get(
  "/traces/:traceId",
  validate({ params: traceDetailParamSchema }),
  requireProjectOwner,
  traceDetail
);

export default router;
