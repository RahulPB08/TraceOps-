import mongoose from "mongoose";
import { env } from "../config/env.js";
import { NOTIFICATION_EVENT_TYPES } from "../config/notificationDefaults.js";

const notificationEventSchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true
    },
    eventId: {
      type: String,
      required: true,
      unique: true
    },
    eventType: {
      type: String,
      required: true,
      enum: NOTIFICATION_EVENT_TYPES
    },
    schemaVersion: {
      type: String,
      default: "1.0"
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
    routingStatus: {
      type: String,
      enum: ["pending", "routed", "failed"],
      default: "pending"
    },
    routingAttempts: {
      type: Number,
      default: 0,
      min: 0
    },
    nextRoutingAttemptAt: {
      type: Date,
      default: Date.now
    },
    processedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

notificationEventSchema.index({ routingStatus: 1, nextRoutingAttemptAt: 1 });
// Only expire already-routed events; never delete pending outbox events!
notificationEventSchema.index(
  { processedAt: 1 },
  {
    expireAfterSeconds: env.NOTIFICATION_RETENTION_DAYS * 86400,
    partialFilterExpression: { routingStatus: "routed", processedAt: { $type: "date" } }
  }
);

export const NotificationEvent = mongoose.model("NotificationEvent", notificationEventSchema);
