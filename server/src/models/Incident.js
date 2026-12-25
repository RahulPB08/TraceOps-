import mongoose from "mongoose";
import {
  ALERT_METRICS,
  ALERT_OPERATORS,
  ALERT_SCOPES,
  ALERT_SEVERITIES
} from "../config/alertDefaults.js";

const timelineEventSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      required: true,
      enum: [
        "detected",
        "acknowledged",
        "recovery_started",
        "recovery_interrupted",
        "auto_resolved",
        "manual_resolved",
        "rule_disabled",
        "rule_deleted",
        "rule_config_changed",
        "monitor_paused",
        "monitor_deleted",
        "monitor_config_changed"
      ]
    },
    timestamp: {
      type: Date,
      required: true,
      default: Date.now
    },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null
    },
    metricValue: {
      type: Number,
      default: null
    },
    message: {
      type: String,
      required: true,
      maxlength: 300
    }
  },
  { _id: false }
);

const incidentSchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true
    },
    sourceType: {
      type: String,
      enum: ["alert_rule", "uptime_monitor"],
      default: "alert_rule"
    },
    sourceId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null
    },
    ruleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AlertRule",
      default: null
    },
    monitorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "UptimeMonitor",
      default: null
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 180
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
      default: null
    },
    method: {
      type: String,
      default: null
    },
    route: {
      type: String,
      default: null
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
    // Snapshot preserves historical context even after the original rule is edited or deleted.
    ruleConfigurationSnapshot: {
      type: mongoose.Schema.Types.Mixed,
      required: true
    },
    severity: {
      type: String,
      required: true,
      enum: ALERT_SEVERITIES
    },
    status: {
      type: String,
      required: true,
      enum: ["open", "acknowledged", "resolved"],
      default: "open"
    },
    active: {
      type: Boolean,
      required: true,
      default: true
    },
    triggerValue: {
      type: Number,
      required: true
    },
    currentValue: {
      type: Number,
      required: true
    },
    peakValue: {
      type: Number,
      required: true
    },
    sampleCount: {
      type: Number,
      required: true,
      default: 0
    },
    breachCount: {
      type: Number,
      required: true,
      default: 1
    },
    startedAt: {
      type: Date,
      required: true
    },
    detectedAt: {
      type: Date,
      required: true
    },
    lastEvaluatedAt: {
      type: Date,
      required: true
    },
    acknowledgedAt: {
      type: Date,
      default: null
    },
    acknowledgedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null
    },
    resolvedAt: {
      type: Date,
      default: null
    },
    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null
    },
    resolutionType: {
      type: String,
      enum: ["automatic", "manual", "config_change", null],
      default: null
    },
    resolutionReason: {
      type: String,
      default: null,
      maxlength: 300
    },
    durationMs: {
      type: Number,
      default: null
    },
    relatedTraceIds: {
      type: [String],
      default: []
    },
    timeline: {
      type: [timelineEventSchema],
      default: []
    }
  },
  {
    timestamps: true
  }
);

// Database-level deduplication: at most ONE active incident per alert rule OR uptime monitor.
incidentSchema.index(
  { projectId: 1, ruleId: 1 },
  {
    unique: true,
    name: "uniq_active_rule_incident",
    partialFilterExpression: { active: true, ruleId: { $type: "objectId" } }
  }
);
incidentSchema.index(
  { projectId: 1, monitorId: 1 },
  {
    unique: true,
    name: "uniq_active_monitor_incident",
    partialFilterExpression: { active: true, monitorId: { $type: "objectId" } }
  }
);

incidentSchema.index({ projectId: 1, status: 1, startedAt: -1 });
incidentSchema.index({ projectId: 1, ruleId: 1, startedAt: -1 });
incidentSchema.index({ projectId: 1, monitorId: 1, startedAt: -1 });

export const Incident = mongoose.model("Incident", incidentSchema);
