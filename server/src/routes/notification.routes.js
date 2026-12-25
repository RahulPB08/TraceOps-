import { Router } from "express";
import rateLimit from "express-rate-limit";
import { env } from "../config/env.js";
import { requireAuth } from "../middlewares/auth.js";
import { requireProjectOwner } from "../middlewares/projectOwnership.js";
import { validate } from "../middlewares/validate.js";
import { projectIdParamSchema } from "../validators/project.validator.js";
import {
  integrationIdParamSchema,
  deliveryIdParamSchema,
  incidentNotificationsParamSchema,
  createIntegrationSchema,
  updateIntegrationSchema,
  integrationStatusSchema,
  deliveryOverviewQuerySchema,
  deliveryListQuerySchema
} from "../validators/notification.validator.js";
import {
  notificationsListIntegrations,
  notificationsCreateIntegration,
  notificationsGetIntegration,
  notificationsUpdateIntegration,
  notificationsSetIntegrationStatus,
  notificationsDeleteIntegration,
  notificationsTestIntegration,
  notificationsOverview,
  notificationsListDeliveries,
  notificationsGetDelivery,
  notificationsIncidentDeliveries,
  notificationsRetryDelivery
} from "../controllers/notification.controller.js";

const router = Router({ mergeParams: true });

const testAndRetryLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.NODE_ENV === "test" ? 100 : 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: "RATE_LIMIT_EXCEEDED",
      message: "Notification action rate limit exceeded. Please retry later."
    }
  }
});

router.use(requireAuth);

router.get(
  "/notifications/integrations",
  validate({ params: projectIdParamSchema }),
  requireProjectOwner,
  notificationsListIntegrations
);

router.post(
  "/notifications/integrations",
  validate({ params: projectIdParamSchema, body: createIntegrationSchema }),
  requireProjectOwner,
  notificationsCreateIntegration
);

router.get(
  "/notifications/integrations/:integrationId",
  validate({ params: integrationIdParamSchema }),
  requireProjectOwner,
  notificationsGetIntegration
);

router.patch(
  "/notifications/integrations/:integrationId",
  validate({ params: integrationIdParamSchema, body: updateIntegrationSchema }),
  requireProjectOwner,
  notificationsUpdateIntegration
);

router.patch(
  "/notifications/integrations/:integrationId/status",
  validate({ params: integrationIdParamSchema, body: integrationStatusSchema }),
  requireProjectOwner,
  notificationsSetIntegrationStatus
);

router.delete(
  "/notifications/integrations/:integrationId",
  validate({ params: integrationIdParamSchema }),
  requireProjectOwner,
  notificationsDeleteIntegration
);

router.post(
  "/notifications/integrations/:integrationId/test",
  testAndRetryLimiter,
  validate({ params: integrationIdParamSchema }),
  requireProjectOwner,
  notificationsTestIntegration
);

router.get(
  "/notifications/overview",
  validate({ params: projectIdParamSchema, query: deliveryOverviewQuerySchema }),
  requireProjectOwner,
  notificationsOverview
);

router.get(
  "/notifications/deliveries",
  validate({ params: projectIdParamSchema, query: deliveryListQuerySchema }),
  requireProjectOwner,
  notificationsListDeliveries
);

router.get(
  "/notifications/deliveries/:deliveryId",
  validate({ params: deliveryIdParamSchema }),
  requireProjectOwner,
  notificationsGetDelivery
);

router.post(
  "/notifications/deliveries/:deliveryId/retry",
  testAndRetryLimiter,
  validate({ params: deliveryIdParamSchema }),
  requireProjectOwner,
  notificationsRetryDelivery
);

router.get(
  "/incidents/:incidentId/notifications",
  validate({ params: incidentNotificationsParamSchema }),
  requireProjectOwner,
  notificationsIncidentDeliveries
);

export default router;
