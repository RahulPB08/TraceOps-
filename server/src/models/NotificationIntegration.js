import mongoose from "mongoose";
import {
  NOTIFICATION_PROVIDERS,
  NOTIFICATION_EVENT_TYPES,
  NOTIFICATION_SEVERITIES,
  NOTIFICATION_SOURCE_TYPES
} from "../config/notificationDefaults.js";

const notificationIntegrationSchema = new mongoose.Schema(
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
    provider: {
      type: String,
      required: true,
      enum: NOTIFICATION_PROVIDERS
    },
    encryptedWebhookUrl: {
      type: String,
      required: true,
      select: false
    },
    destinationPreview: {
      type: String,
      required: true,
      maxlength: 200
    },
    encryptedSigningSecret: {
      type: String,
      default: null,
      select: false
    },
    hasSigningSecret: {
      type: Boolean,
      default: false
    },
    eventTypes: {
      type: [String],
      required: true,
      validate: {
        validator: (arr) =>
          Array.isArray(arr) &&
          arr.length > 0 &&
          arr.every((t) => NOTIFICATION_EVENT_TYPES.includes(t)),
        message: "At least one valid notification event type is required"
      }
    },
    minimumSeverity: {
      type: String,
      enum: NOTIFICATION_SEVERITIES,
      default: "warning"
    },
    serviceNames: {
      type: [String],
      default: []
    },
    sourceTypes: {
      type: [String],
      default: () => [...NOTIFICATION_SOURCE_TYPES]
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
    lastSuccessfulDeliveryAt: {
      type: Date,
      default: null
    },
    lastFailedDeliveryAt: {
      type: Date,
      default: null
    },
    lastErrorMessage: {
      type: String,
      default: null,
      maxlength: 240
    },
    consecutiveFailures: {
      type: Number,
      default: 0,
      min: 0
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

notificationIntegrationSchema.index({ projectId: 1, enabled: 1 });
notificationIntegrationSchema.index({ projectId: 1, provider: 1 });

export const NotificationIntegration = mongoose.model(
  "NotificationIntegration",
  notificationIntegrationSchema
);
