function roundPercent(value) {
  return Math.round(value * 100) / 100;
}

export function calculateDeliveryCoverage(eventsDelivered, eventsCollected) {
  if (!eventsCollected || eventsCollected <= 0) return null;
  return roundPercent((eventsDelivered / eventsCollected) * 100);
}

export function calculateFinalizedSuccessRate(eventsDelivered, eventsDropped) {
  const finalized = (eventsDelivered || 0) + (eventsDropped || 0);
  if (finalized <= 0) return null;
  return roundPercent((eventsDelivered / finalized) * 100);
}

export function calculateEventDropRate(eventsDropped, eventsCollected) {
  if (!eventsCollected || eventsCollected <= 0) return null;
  return roundPercent((eventsDropped / eventsCollected) * 100);
}

export function calculateQueueUtilization(queuedEvents, queueCapacity) {
  if (!queueCapacity || queueCapacity <= 0) return null;
  return roundPercent(((queuedEvents || 0) / queueCapacity) * 100);
}

export function calculateBatchSuccessRate(successfulBatches, batchAttempts) {
  if (!batchAttempts || batchAttempts <= 0) return null;
  return roundPercent(((successfulBatches || 0) / batchAttempts) * 100);
}

export function computeDerivedMetrics(counters = {}, queue = {}) {
  const eventsCollected = counters.eventsCollected || 0;
  const eventsDelivered = counters.eventsDelivered || 0;
  const eventsDropped = counters.eventsDropped || 0;
  const queuedEvents = counters.queuedEvents || 0;
  const inFlightEvents = counters.inFlightEvents || 0;
  const batchAttempts = counters.batchAttempts || 0;
  const successfulBatches = counters.successfulBatches || 0;
  const queueCapacity = queue.capacity || 0;

  return {
    deliveryCoveragePercent: calculateDeliveryCoverage(eventsDelivered, eventsCollected),
    finalizedSuccessRatePercent: calculateFinalizedSuccessRate(eventsDelivered, eventsDropped),
    eventDropRatePercent: calculateEventDropRate(eventsDropped, eventsCollected),
    queueUtilizationPercent: calculateQueueUtilization(queuedEvents, queueCapacity),
    batchSuccessRatePercent: calculateBatchSuccessRate(successfulBatches, batchAttempts),
    accountingGap:
      eventsCollected - (eventsDelivered + eventsDropped + queuedEvents + inFlightEvents)
  };
}
