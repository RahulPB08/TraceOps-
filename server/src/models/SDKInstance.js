import mongoose from "mongoose";
import { SDK_HEALTH_LIMITS } from "../config/sdkHealthDefaults.js";

const countersSchema = new mongoose.Schema(
  {
    eventsCollected: { type: Number, default: 0, min: 0 },
    eventsDelivered: { type: Number, default: 0, min: 0 },
    eventsDropped: { type: Number, default: 0, min: 0 },
    queuedEvents: { type: Number, default: 0, min: 0 },
    inFlightEvents: { type: Number, default: 0, min: 0 },
    batchAttempts: { type: Number, default: 0, min: 0 },
    successfulBatches: { type: Number, default: 0, min: 0 },
    failedBatches: { type: Number, default: 0, min: 0 },
    retryAttempts: { type: Number, default: 0, min: 0 },
    timeouts: { type: Number, default: 0, min: 0 },
    networkFailures: { type: Number, default: 0, min: 0 },
    httpRejections: { type: Number, default: 0, min: 0 },
    consecutiveFailures: { type: Number, default: 0, min: 0 }
  },
  { _id: false }
);

const droppedByReasonSchema = new mongoose.Schema(
  {
    queueOverflow: { type: Number, default: 0, min: 0 },
    retryExhausted: { type: Number, default: 0, min: 0 },
    permanentRejection: { type: Number, default: 0, min: 0 },
    shutdownTimeout: { type: Number, default: 0, min: 0 }
  },
  { _id: false }
);

const queueSchema = new mongoose.Schema(
  {
    capacity: { type: Number, default: 0, min: 0 },
    maxObservedSize: { type: Number, default: 0, min: 0 }
  },
  { _id: false }
);

const timestampsSchema = new mongoose.Schema(
  {
    lastCollectedAt: { type: Date, default: null },
    lastSuccessfulDeliveryAt: { type: Date, default: null },
    lastFailedDeliveryAt: { type: Date, default: null },
    lastFlushAt: { type: Date, default: null }
  },
  { _id: false }
);

const sdkInstanceSchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true
    },
    instanceId: {
      type: String,
      required: true,
      trim: true
    },
    serviceName: {
      type: String,
      required: true,
      trim: true
    },
    sdkVersion: {
      type: String,
      required: true,
      trim: true
    },
    startedAt: {
      type: Date,
      required: true
    },
    firstSeenAt: {
      type: Date,
      required: true,
      default: Date.now
    },
    lastSeenAt: {
      type: Date,
      required: true,
      default: Date.now
    },
    lastReportedAt: {
      type: Date,
      required: true
    },
    reportIntervalMs: {
      type: Number,
      required: true,
      min: 1000
    },
    lastSequence: {
      type: Number,
      required: true,
      min: 1
    },
    counters: {
      type: countersSchema,
      default: () => ({})
    },
    droppedByReason: {
      type: droppedByReasonSchema,
      default: () => ({})
    },
    queue: {
      type: queueSchema,
      default: () => ({})
    },
    timestamps: {
      type: timestampsSchema,
      default: () => ({})
    },
    shutdownReportedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

sdkInstanceSchema.index({ projectId: 1, instanceId: 1 }, { unique: true });
sdkInstanceSchema.index({ projectId: 1, serviceName: 1, lastSeenAt: -1 });
sdkInstanceSchema.index({ projectId: 1, lastSeenAt: -1 });
sdkInstanceSchema.index(
  { lastSeenAt: 1 },
  { expireAfterSeconds: SDK_HEALTH_LIMITS.INSTANCE_RETENTION_DAYS * 86400 }
);

export const SDKInstance = mongoose.model("SDKInstance", sdkInstanceSchema);
