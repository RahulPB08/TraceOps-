import mongoose from "mongoose";
import { env } from "../config/env.js";
import { UPTIME_LIMITS, UPTIME_OUTCOMES } from "../config/uptimeDefaults.js";

const uptimeCheckSchema = new mongoose.Schema({
  projectId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Project",
    required: true
  },
  monitorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "UptimeMonitor",
    required: true
  },
  configurationVersion: {
    type: Number,
    required: true,
    default: 1
  },
  scheduledAt: {
    type: Date,
    required: true
  },
  startedAt: {
    type: Date,
    required: true
  },
  completedAt: {
    type: Date,
    required: true
  },
  success: {
    type: Boolean,
    required: true
  },
  eligibleForAvailability: {
    type: Boolean,
    required: true
  },
  isManual: {
    type: Boolean,
    default: false
  },
  statusCode: {
    type: Number,
    default: null
  },
  responseTimeMs: {
    type: Number,
    required: true,
    min: 0
  },
  outcome: {
    type: String,
    required: true,
    enum: UPTIME_OUTCOMES
  },
  errorCode: {
    type: String,
    default: null,
    maxlength: 64
  },
  errorMessage: {
    type: String,
    default: null,
    maxlength: UPTIME_LIMITS.MAX_ERROR_MESSAGE_LENGTH
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

// Prevent duplicate scheduled checks for the same monitor and slot.
uptimeCheckSchema.index(
  { monitorId: 1, scheduledAt: 1 },
  { unique: true, partialFilterExpression: { isManual: false } }
);
uptimeCheckSchema.index({ projectId: 1, monitorId: 1, startedAt: -1 });
uptimeCheckSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: env.UPTIME_CHECK_RETENTION_DAYS * 86400 }
);

export const UptimeCheck = mongoose.model("UptimeCheck", uptimeCheckSchema);
