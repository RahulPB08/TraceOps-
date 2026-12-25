import mongoose from "mongoose";
import {
  ALERT_METRICS,
  ALERT_OPERATORS,
  ALERT_SCOPES,
  ALERT_SEVERITIES,
  ALERT_LIMITS,
  VALID_HTTP_METHODS
} from "../config/alertDefaults.js";

const evaluationStateSchema = new mongoose.Schema(
  {
    configurationVersion: { type: Number, default: 1 },
    lastEvaluatedAt: { type: Date, default: null },
    nextEvaluationAt: { type: Date, default: Date.now },
    lastEvaluationSlot: { type: Date, default: null },
    lastMetricValue: { type: Number, default: null },
    lastSampleCount: { type: Number, default: 0 },
    breachCount: { type: Number, default: 0, min: 0 },
    recoveryCount: { type: Number, default: 0, min: 0 },
    evaluationStatus: {
      type: String,
      enum: ["pending", "healthy", "breached", "recovering", "insufficient_data", "error"],
      default: "pending"
    },
    lastErrorAt: { type: Date, default: null }
  },
  { _id: false }
);

const alertRuleSchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true,
      index: true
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
      maxlength: 500
    },
    scope: {
      type: String,
      required: true,
      enum: ALERT_SCOPES
    },
    serviceName: {
      type: String,
      default: null,
      trim: true,
      maxlength: 100
    },
    method: {
      type: String,
      default: null,
      enum: [...VALID_HTTP_METHODS, null]
    },
    route: {
      type: String,
      default: null,
      trim: true,
      maxlength: 256
    },
    metric: {
      type: String,
      required: true,
      enum: ALERT_METRICS
    },
    operator: {
      type: String,
      required: true,
      enum: ALERT_OPERATORS
    },
    threshold: {
      type: Number,
      required: true
    },
    recoveryThreshold: {
      type: Number,
      required: true
    },
    windowSeconds: {
      type: Number,
      required: true,
      min: ALERT_LIMITS.MIN_WINDOW_SECONDS,
      max: ALERT_LIMITS.MAX_WINDOW_SECONDS
    },
    evaluationIntervalSeconds: {
      type: Number,
      required: true,
      min: ALERT_LIMITS.MIN_EVALUATION_INTERVAL_SECONDS,
      max: ALERT_LIMITS.MAX_EVALUATION_INTERVAL_SECONDS
    },
    minimumSamples: {
      type: Number,
      required: true,
      min: 1,
      max: ALERT_LIMITS.MAX_MINIMUM_SAMPLES
    },
    consecutiveBreaches: {
      type: Number,
      required: true,
      min: 1,
      max: ALERT_LIMITS.MAX_CONSECUTIVE_COUNT
    },
    consecutiveRecoveries: {
      type: Number,
      required: true,
      min: 1,
      max: ALERT_LIMITS.MAX_CONSECUTIVE_COUNT
    },
    severity: {
      type: String,
      required: true,
      enum: ALERT_SEVERITIES,
      default: "warning"
    },
    enabled: {
      type: Boolean,
      default: true
    },
    configurationVersion: {
      type: Number,
      default: 1,
      min: 1
    },
    // Embedded persistent state keeps evaluation updates atomic per rule without transactions.
    evaluationState: {
      type: evaluationStateSchema,
      default: () => ({})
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

alertRuleSchema.index({ enabled: 1, "evaluationState.nextEvaluationAt": 1 });
alertRuleSchema.index({ projectId: 1, createdAt: -1 });

export const AlertRule = mongoose.model("AlertRule", alertRuleSchema);
