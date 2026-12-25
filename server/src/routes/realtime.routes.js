import { Router } from "express";
import { requireAuth } from "../middlewares/auth.js";
import { requireProjectOwner } from "../middlewares/projectOwnership.js";
import { validate } from "../middlewares/validate.js";
import { projectIdParamSchema } from "../validators/project.validator.js";
import { streamProjectEvents } from "../controllers/realtime.controller.js";

const router = Router({ mergeParams: true });

router.use(requireAuth);

router.get(
  "/events/stream",
  validate({ params: projectIdParamSchema }),
  requireProjectOwner,
  streamProjectEvents
);

export default router;
