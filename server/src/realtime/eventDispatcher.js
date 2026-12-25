import crypto from "node:crypto";
import { VALID_EVENT_TYPE_SET } from "./eventTypes.js";
import { logger } from "../config/logger.js";

/**
 * Lightweight in-process monitoring event dispatcher.
 * - Single-instance only; replaceable behind this publish/subscribe interface.
 * - Dispatches asynchronously via setImmediate so listeners never block telemetry ingestion.
 */
export function createEventDispatcher({ maxListeners = 20 } = {}) {
  const listeners = new Set();
  let publishedCount = 0;

  function subscribe(fn) {
    if (listeners.size >= maxListeners) {
      throw new Error("Maximum monitoring event dispatcher listeners reached");
    }
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }

  function publish({ type, projectId, data = {}, occurredAt = new Date().toISOString() }) {
    if (!VALID_EVENT_TYPE_SET.has(type)) {
      logger.warn({ type }, "Ignored unknown realtime monitoring event type");
      return null;
    }
    if (!projectId) {
      return null;
    }

    const event = {
      id: crypto.randomUUID(),
      type,
      schemaVersion: 1,
      projectId: projectId.toString(),
      occurredAt,
      data
    };

    publishedCount += 1;

    if (listeners.size === 0) {
      return event;
    }

    setImmediate(() => {
      for (const listener of listeners) {
        try {
          listener(event);
        } catch (err) {
          logger.error(
            { eventType: event.type, errName: err?.name, errMessage: err?.message },
            "Realtime event listener failed"
          );
        }
      }
    });

    return event;
  }

  return {
    publish,
    subscribe,
    getPublishedCount: () => publishedCount,
    getListenerCount: () => listeners.size
  };
}

export const monitoringEvents = createEventDispatcher();
