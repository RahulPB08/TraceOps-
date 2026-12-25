export function computeBarPosition(offsetMs = 0, durationMs = 0, totalDurationMs = 1) {
  const total = totalDurationMs > 0 ? totalDurationMs : 1;
  const safeOffset = Math.max(0, Number.isFinite(offsetMs) ? offsetMs : 0);
  const safeDuration = Math.max(0, Number.isFinite(durationMs) ? durationMs : 0);

  const rawLeft = (safeOffset / total) * 100;
  const leftPct = Math.min(98.5, Math.max(0, rawLeft));
  const rawWidth = (safeDuration / total) * 100;
  // Keep zero-duration or tiny spans visibly clickable inside the timeline bar track.
  const minWidth = safeDuration === 0 ? 1.5 : 2;
  const widthPct = Math.max(minWidth, Math.min(100 - leftPct, rawWidth));

  return {
    leftPct: Number(leftPct.toFixed(2)),
    widthPct: Number(widthPct.toFixed(2))
  };
}

export function buildTimelineTicks(totalDurationMs = 0) {
  const total = Math.max(0, Number.isFinite(totalDurationMs) ? totalDurationMs : 0);
  return [0, 0.25, 0.5, 0.75, 1].map((fraction) => ({
    pct: fraction * 100,
    label: `${Math.round(total * fraction)} ms`
  }));
}

export function filterVisibleSpans(spans, collapsedIds) {
  if (!Array.isArray(spans) || spans.length === 0) {
    return [];
  }
  if (!collapsedIds || collapsedIds.size === 0) {
    return spans;
  }

  const byId = new Map(spans.map((span) => [span.spanId, span]));

  function isHiddenByAncestor(span) {
    const seen = new Set([span.spanId]);
    let currentParentId = span.parentSpanId;

    while (currentParentId && byId.has(currentParentId) && !seen.has(currentParentId)) {
      if (collapsedIds.has(currentParentId)) {
        return true;
      }
      seen.add(currentParentId);
      currentParentId = byId.get(currentParentId).parentSpanId;
    }

    return false;
  }

  return spans.filter((span) => !isHiddenByAncestor(span));
}
