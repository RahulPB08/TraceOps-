import { ingestEvents } from "../services/ingest.service.js";
import { sendSuccess } from "../utils/response.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const ingest = asyncHandler(async (req, res) => {
  const result = await ingestEvents(req.project._id, req.body.events);
  sendSuccess(res, result, 202);
});
