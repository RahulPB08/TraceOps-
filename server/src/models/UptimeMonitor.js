import mongoose from "mongoose";
import {
  UPTIME_METHODS,
  UPTIME_STATUSES,
  UPTIME_OUTCOMES,
  UPTIME_DEFAULTS,
  UPTIME_LIMITS
} from "../config/uptimeDefaults.js";

const uptimeMonitorSchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120
    },
    description: {
      type: String,
      default: "",
      trim: true,
      maxlength: 400
    },
    url: {
      type: String,
      required: true,
      trim: true,
      maxlength: UPTIME_LIMITS.MAX_URL_LENGTH
    },
    method: {
      type: String,
      enum: UPTIME_METHODS,
      default: UPTIME_DEFAULTS.METHOD
    },
    expectedStatusCodes: {
      type: [Number],
      default: () => [...UPTIME_DEFAULTS.EXPECTED_STATUS_CODES]
    },
    intervalSeconds: {
      type: Number,
      default: UPTIME_DEFAULTS.INTERVAL_SECONDS,
      min: UPTIME_LIMITS.MIN_INTERVAL_SECONDS,
      max: UPTIME_LIMITS.MAX_INTERVAL_SECONDS
    },
    timeoutMs: {
      type: Number,
      default: UPTIME_DEFAULTS.TIMEOUT_MS,
      min: UPTIME_LIMITS.MIN_TIMEOUT_MS,
      max: UPTIME_LIMITS.MAX_TIMEOUT_MS
    },
    failureThreshold: {
      type: Number,
      default: UPTIME_DEFAULTS.FAILURE_THRESHOLD,
      min: UPTIME_LIMITS.MIN_THRESHOLD_COUNT,
      max: UPTIME_LIMITS.MAX_THRESHOLD_COUNT
    },
    recoveryThreshold: {
      type: Number,
      default: UPTIME_DEFAULTS.RECOVERY_THRESHOLD,
      min: UPTIME_LIMITS.MIN_THRESHOLD_COUNT,
      max: UPTIME_LIMITS.MAX_THRESHOLD_COUNT
    },
    responseTimeThresholdMs: {
      type: Number,
      default: UPTIME_DEFAULTS.RESPONSE_TIME_THRESHOLD_MS,
      min: 50,
      max: UPTIME_LIMITS.MAX_RESPONSE_TIME_THRESHOLD_MS
    },
    serviceName: {
      type: String,
      default: null,
      trim: true,
      maxlength: 100
    },
    enabled: {
      type: Boolean,
      default: true
    },
    status: {
      type: String,
      enum: UPTIME_STATUSES,
      default: "pending"
    },
    consecutiveFailures: {
      type: Number,
      default: 0,
      min: 0
    },
    consecutiveSuccesses: {
      type: Number,
      default: 0,
      min: 0
    },
    firstFailureAt: {
      type: Date,
      default: null
    },
    lastCheckAt: {
      type: Date,
      default: null
    },
    lastSuccessfulCheckAt: {
      type: Date,
      default: null
    },
    lastFailedCheckAt: {
      type: Date,
      default: null
    },
    lastResponseTimeMs: {
      type: Number,
      default: null
    },
    lastStatusCode: {
      type: Number,
      default: null
    },
    lastOutcome: {
      type: String,
      enum: [...UPTIME_OUTCOMES, null],
      default: null
    },
    lastErrorMessage: {
      type: String,
      default: null,
      maxlength: UPTIME_LIMITS.MAX_ERROR_MESSAGE_LENGTH
    },
    nextCheckAt: {
      type: Date,
      default: Date.now
    },
    lastProcessedSlot: {
      type: Date,
      default: null
    },
    configurationVersion: {
      type: Number,
      default: 1,
      min: 1
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    }
  },
  {
    timestamps: true
  }
);

uptimeMonitorSchema.index({ enabled: 1, nextCheckAt: 1 });
uptimeMonitorSchema.index({ projectId: 1, status: 1 });
uptimeMonitorSchema.index({ projectId: 1, serviceName: 1 });

export const UptimeMonitor = mongoose.model("UptimeMonitor", uptimeMonitorSchema);
