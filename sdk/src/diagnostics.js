import crypto from "node:crypto";
import fs from "node:fs";

function readPackageVersion() {
  try {
    const raw = fs.readFileSync(new URL("../package.json", import.meta.url), "utf8");
    const parsed = JSON.parse(raw);
    return typeof parsed.version === "string" ? parsed.version : "0.0.0";
  } catch {
    return "0.0.0";
  }
}

export const SDK_VERSION = readPackageVersion();

export function createInstanceIdentity({ serviceName, sdkVersion = SDK_VERSION }) {
  return {
    instanceId: crypto.randomUUID(),
    serviceName,
    sdkVersion,
    startedAt: new Date().toISOString()
  };
}

/**
 * Lightweight local diagnostic accounting for a single SDK instance.
 * Maintains the invariant:
 *   eventsCollected === eventsDelivered + eventsDropped + queuedEvents + inFlightEvents
 */
export class DiagnosticCounters {
  constructor({ identity, queueCapacity }) {
    this.identity = identity;
    this.queueCapacity = queueCapacity;

    this.eventsCollected = 0;
    this.eventsDelivered = 0;
    this.eventsDropped = 0;
    this.queuedEvents = 0;
    this.inFlightEvents = 0;
    this.maxObservedQueueSize = 0;

    this.droppedByReason = {
      queueOverflow: 0,
      retryExhausted: 0,
      permanentRejection: 0,
      shutdownTimeout: 0
    };

    this.batchAttempts = 0;
    this.successfulBatches = 0;
    this.failedBatches = 0;
    this.retryAttempts = 0;
    this.timeouts = 0;
    this.networkFailures = 0;
    this.httpRejections = 0;
    this.consecutiveFailures = 0;

    this.lastCollectedAt = null;
    this.lastSuccessfulDeliveryAt = null;
    this.lastFailedDeliveryAt = null;
    this.lastFlushAt = null;
    this.lastHealthReportAt = null;
  }

  recordCollected(currentQueueLength, overflowDropped = 0) {
    this.eventsCollected += 1;
    this.lastCollectedAt = new Date().toISOString();

    if (overflowDropped > 0) {
      this.eventsDropped += overflowDropped;
      this.droppedByReason.queueOverflow += overflowDropped;
    }

    this.queuedEvents = currentQueueLength;
    if (currentQueueLength > this.maxObservedQueueSize) {
      this.maxObservedQueueSize = currentQueueLength;
    }
  }

  recordBatchStart(batchLength, remainingQueueLength) {
    this.queuedEvents = remainingQueueLength;
    this.inFlightEvents += batchLength;
    this.batchAttempts += 1;
  }

  recordTransportAttempt({ isRetry = false, isTimeout = false, isNetworkError = false } = {}) {
    if (isRetry) {
      this.retryAttempts += 1;
    }
    if (isTimeout) {
      this.timeouts += 1;
    }
    if (isNetworkError) {
      this.networkFailures += 1;
    }
  }

  recordBatchSuccess(batchLength, deliveredCount = batchLength, remainingQueueLength = null) {
    const safeDelivered = Math.min(batchLength, Math.max(0, deliveredCount));
    const unaccounted = batchLength - safeDelivered;

    this.inFlightEvents = Math.max(0, this.inFlightEvents - batchLength);
    if (remainingQueueLength !== null) {
      this.queuedEvents = remainingQueueLength;
    }

    this.eventsDelivered += safeDelivered;
    if (unaccounted > 0) {
      this.eventsDropped += unaccounted;
      this.droppedByReason.permanentRejection += unaccounted;
    }

    this.successfulBatches += 1;
    this.consecutiveFailures = 0;
    const nowIso = new Date().toISOString();
    this.lastSuccessfulDeliveryAt = nowIso;
    this.lastFlushAt = nowIso;
  }

  recordBatchFailure(
    batchLength,
    { retryable = true, status = 0, remainingQueueLength = null } = {}
  ) {
    this.inFlightEvents = Math.max(0, this.inFlightEvents - batchLength);
    if (remainingQueueLength !== null) {
      this.queuedEvents = remainingQueueLength;
    }

    this.eventsDropped += batchLength;
    if (!retryable && status >= 400 && status < 500) {
      this.droppedByReason.permanentRejection += batchLength;
      this.httpRejections += 1;
    } else {
      this.droppedByReason.retryExhausted += batchLength;
    }

    this.failedBatches += 1;
    this.consecutiveFailures += 1;
    const nowIso = new Date().toISOString();
    this.lastFailedDeliveryAt = nowIso;
    this.lastFlushAt = nowIso;
  }

  recordShutdownDrop(droppedCount) {
    if (droppedCount <= 0) return;
    this.eventsDropped += droppedCount;
    this.droppedByReason.shutdownTimeout += droppedCount;
    this.queuedEvents = 0;
  }

  recordHealthReportSuccess(timestamp = new Date().toISOString()) {
    this.lastHealthReportAt = timestamp;
  }

  snapshot({ isFlushing = false, queueLength = this.queuedEvents } = {}) {
    return {
      instanceId: this.identity.instanceId,
      serviceName: this.identity.serviceName,
      sdkVersion: this.identity.sdkVersion,
      startedAt: this.identity.startedAt,

      // Backward-compatible fields used by existing SDK callers and tests.
      queued: queueLength,
      sent: this.eventsDelivered,
      dropped: this.eventsDropped,
      isFlushing,

      eventsCollected: this.eventsCollected,
      eventsDelivered: this.eventsDelivered,
      eventsDropped: this.eventsDropped,
      queuedEvents: queueLength,
      inFlightEvents: this.inFlightEvents,

      queueCapacity: this.queueCapacity,
      maxObservedQueueSize: this.maxObservedQueueSize,

      batchAttempts: this.batchAttempts,
      successfulBatches: this.successfulBatches,
      failedBatches: this.failedBatches,
      retryAttempts: this.retryAttempts,
      timeouts: this.timeouts,
      networkFailures: this.networkFailures,
      httpRejections: this.httpRejections,
      consecutiveFailures: this.consecutiveFailures,

      droppedByReason: { ...this.droppedByReason },

      lastCollectedAt: this.lastCollectedAt,
      lastSuccessfulDeliveryAt: this.lastSuccessfulDeliveryAt,
      lastFailedDeliveryAt: this.lastFailedDeliveryAt,
      lastFlushAt: this.lastFlushAt,
      lastHealthReportAt: this.lastHealthReportAt
    };
  }
}
