import mongoose from "mongoose";
import { env } from "../config/env.js";

const SECONDS_PER_DAY = 24 * 60 * 60;
const VALID_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const VALID_OUTCOMES = ["completed", "aborted"];

const requestEventSchema = new mongoose.Schema(
  {
    eventId: {
      type: String,
      required: true,
      maxlength: 128
    },
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true
    },
    serviceName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100
    },
    requestId: {
      type: String,
      required: true,
      maxlength: 128
    },
    traceId: {
      type: String,
      required: true,
      maxlength: 64
    },
    spanId: {
      type: String,
      required: true,
      maxlength: 64
    },
    parentSpanId: {
      type: String,
      default: null,
      maxlength: 64
    },
    traceFlags: {
      type: String,
      default: "01",
      maxlength: 2
    },
    method: {
      type: String,
      required: true,
      enum: VALID_METHODS
    },
    route: {
      type: String,
      required: true,
      maxlength: 256
    },
    statusCode: {
      type: Number,
      required: true,
      min: 0,
      max: 599
    },
    durationMs: {
      type: Number,
      required: true,
      min: 0
    },
    isError: {
      type: Boolean,
      required: true
    },
    outcome: {
      type: String,
      required: true,
      enum: VALID_OUTCOMES
    },
    startedAt: {
      type: Date,
      required: true
    },
    completedAt: {
      type: Date,
      required: true
    },
    receivedAt: {
      type: Date,
      default: Date.now
    }
  },
  {
    versionKey: false
  }
);

// Prevent duplicate ingestion when SDK batches are retried.
requestEventSchema.index({ projectId: 1, eventId: 1 }, { unique: true });

// Core dashboard, analytics, endpoint, and trace query indexes.
requestEventSchema.index({ projectId: 1, startedAt: -1 });
requestEventSchema.index({ projectId: 1, serviceName: 1, startedAt: -1 });
requestEventSchema.index({ projectId: 1, method: 1, route: 1, startedAt: -1 });
requestEventSchema.index({ projectId: 1, traceId: 1 });
// Request detail fallback lookup by requestId (shared across spans of a propagated request).
requestEventSchema.index({ projectId: 1, requestId: 1, startedAt: -1 });
requestEventSchema.index({ projectId: 1, traceId: 1, spanId: 1 });

// Automatic retention cleanup via configurable TTL index.
requestEventSchema.index(
  { receivedAt: 1 },
  { expireAfterSeconds: env.EVENT_RETENTION_DAYS * SECONDS_PER_DAY }
);

export const RequestEvent = mongoose.model("RequestEvent", requestEventSchema);
