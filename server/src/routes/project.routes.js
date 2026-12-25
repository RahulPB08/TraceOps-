import { Router } from "express";
import {
  create,
  list,
  getOne,
  update,
  remove,
  rotateKey
} from "../controllers/project.controller.js";
import { requireAuth } from "../middlewares/auth.js";
import { requireProjectOwner } from "../middlewares/projectOwnership.js";
import { validate } from "../middlewares/validate.js";
import {
  createProjectSchema,
  updateProjectSchema,
  projectIdParamSchema
} from "../validators/project.validator.js";

const router = Router();

router.use(requireAuth);

router.post("/", validate({ body: createProjectSchema }), create);
router.get("/", list);

router.get("/:projectId", validate({ params: projectIdParamSchema }), requireProjectOwner, getOne);
router.patch(
  "/:projectId",
  validate({ params: projectIdParamSchema, body: updateProjectSchema }),
  requireProjectOwner,
  update
);
router.delete(
  "/:projectId",
  validate({ params: projectIdParamSchema }),
  requireProjectOwner,
  remove
);
router.post(
  "/:projectId/rotate-key",
  validate({ params: projectIdParamSchema }),
  requireProjectOwner,
  rotateKey
);

export default router;
