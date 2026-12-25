import { BaseEdge, EdgeLabelRenderer, getBezierPath } from "@xyflow/react";
import { getHealthStyle } from "../../utils/graphLayout.js";
import { formatNumber, formatPercent } from "../../utils/format.js";

export function DependencyEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  markerEnd,
  selected
}) {
  // Offset label position slightly when reverse edge exists (bidirectional communication).
  const offset = data?.isBidirectional ? 18 : 0;
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX: sourceX + offset,
    sourceY,
    targetX: targetX + offset,
    targetY,
    sourcePosition,
    targetPosition
  });

  const healthStyle = getHealthStyle(data?.healthStatus);
  const strokeColor = selected
    ? "#0f172a"
    : data?.healthStatus === "critical" || data?.healthStatus === "warning"
      ? healthStyle.stroke
      : "#64748b";
  const strokeWidth = selected ? (data?.strokeWidth || 2) + 1 : data?.strokeWidth || 2;

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: strokeColor,
          strokeWidth,
          opacity: data?.dimmed ? 0.2 : 0.9
        }}
      />
      <EdgeLabelRenderer>
        <div
          style={{
            position: "absolute",
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            pointerEvents: "all"
          }}
          className={`nodrag nopan rounded-md border px-2 py-0.5 text-[10px] font-medium shadow-xs cursor-pointer transition-colors ${
            selected
              ? "bg-slate-900 text-white border-slate-900"
              : data?.errorRate >= 5
                ? "bg-rose-50 text-rose-700 border-rose-200 hover:border-rose-400"
                : "bg-white text-slate-700 border-slate-200 hover:border-slate-400"
          } ${data?.dimmed ? "opacity-25" : "opacity-100"}`}
          onClick={() => data?.onSelect?.(id)}
          role="button"
          tabIndex={0}
          aria-label={`Dependency ${data?.source} to ${data?.target}: ${data?.requestCount} requests`}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              data?.onSelect?.(id);
            }
          }}
        >
          <span className="tabular-nums">{formatNumber(data?.requestCount || 0)} req</span>
          {data?.errorRate > 0 && (
            <span className="ml-1.5 tabular-nums">{formatPercent(data.errorRate)} err</span>
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
