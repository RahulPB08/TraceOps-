import mongoose from "mongoose";
import { env } from "../config/env.js";
import {
  DELIVERY_STATUSES,
  NOTIFICATION_EVENT_TYPES,
  NOTIFICATION_LIMITS,
  NOTIFICATION_PROVIDERS
} from "../config/notificationDefaults.js";

const attemptSchema = new mongoose.Schema(
  {
    attemptNumber: { type: Number, required: true, min: 1 },
    startedAt: { type: Date, required: true },
    completedAt: { type: Date, required: true },
    durationMs: { type: Number, required: true, min: 0 },
    httpStatus: { type: Number, default: null },
    outcome: { type: String, required: true },
    errorCode: { type: String, default: null, maxlength: 64 },
    errorMessage: {
      type: String,
      default: null,
      maxlength: NOTIFICATION_LIMITS.MAX_ERROR_MESSAGE_LENGTH
    }
  },
  { _id: false }
);

const notificationDeliverySchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true
    },
    eventId: {
      type: String,
      required: true
    },
    eventType: {
      type: String,
      required: true,
      enum: NOTIFICATION_EVENT_TYPES
    },
    incidentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Incident",
      required: true
    },
    incidentSnapshot: {
      type: mongoose.Schema.Types.Mixed,
      required: true
    },
    occurredAt: {
      type: Date,
      required: true
    },
    integrationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "NotificationIntegration",
      required: true
    },
    integrationName: {
      type: String,
      required: true
    },
    integrationVersion: {
      type: Number,
      required: true,
      min: 1
    },
    provider: {
      type: String,
      required: true,
      enum: NOTIFICATION_PROVIDERS
    },
    status: {
      type: String,
      enum: DELIVERY_STATUSES,
      default: "pending"
    },
    attemptCount: {
      type: Number,
      default: 0,
      min: 0
    },
    manualRetryCount: {
      type: Number,
      default: 0,
      min: 0
    },
    maxAttempts: {
      type: Number,
      default: NOTIFICATION_LIMITS.MAX_ATTEMPTS,
      min: 1
    },
    nextAttemptAt: {
      type: Date,
      default: Date.now
    },
    firstAttemptAt: { type: Date, default: null },
    lastAttemptAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    failedAt: { type: Date, default: null },
    lastHttpStatus: { type: Number, default: null },
    lastErrorCode: { type: String, default: null, maxlength: 64 },
    lastErrorMessage: {
      type: String,
      default: null,
      maxlength: NOTIFICATION_LIMITS.MAX_ERROR_MESSAGE_LENGTH
    },
    leaseOwner: { type: String, default: null },
    leaseExpiresAt: { type: Date, default: null },
    attempts: { type: [attemptSchema], default: [] },
    payloadPreview: { type: mongoose.Schema.Types.Mixed, default: null },
    terminalAt: { type: Date, default: null }
  },
  {
    timestamps: true
  }
);

notificationDeliverySchema.index({ eventId: 1, integrationId: 1 }, { unique: true });
notificationDeliverySchema.index({ status: 1, nextAttemptAt: 1 });
notificationDeliverySchema.index({ status: 1, leaseExpiresAt: 1 });
notificationDeliverySchema.index({ projectId: 1, createdAt: -1 });
notificationDeliverySchema.index({ projectId: 1, incidentId: 1 });
// Expire only terminal deliveries; never expire pending or retry_scheduled records.
notificationDeliverySchema.index(
  { terminalAt: 1 },
  {
    expireAfterSeconds: env.NOTIFICATION_RETENTION_DAYS * 86400,
    partialFilterExpression: {
      status: { $in: ["delivered", "failed", "cancelled"] },
      terminalAt: { $type: "date" }
    }
  }
);

export const NotificationDelivery = mongoose.model(
  "NotificationDelivery",
  notificationDeliverySchema
);
