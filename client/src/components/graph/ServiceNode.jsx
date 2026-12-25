import { Handle, Position } from "@xyflow/react";
import { getHealthStyle } from "../../utils/graphLayout.js";
import { getSdkStatusStyle } from "../../utils/sdkHealth.js";
import { getUptimeStatusStyle } from "../../utils/uptime.js";
import { formatDuration, formatNumber, formatPercent } from "../../utils/format.js";

export function ServiceNode({ data, selected }) {
  const style = getHealthStyle(data.healthStatus);
  const dimmed = data.dimmed;

  return (
    <div
      className={`w-[230px] rounded-xl bg-white border-2 px-3.5 py-3 shadow-sm transition-opacity ${
        selected ? "border-slate-900 ring-2 ring-slate-900/20" : style.borderClass
      } ${dimmed ? "opacity-35" : "opacity-100"}`}
      aria-label={`${data.serviceName} (${style.label})`}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!w-2 !h-2 !bg-slate-400 !border-white"
      />

      <div className="flex items-start justify-between gap-2 mb-2">
        <p className="text-sm font-semibold text-slate-900 truncate" title={data.serviceName}>
          {data.serviceName}
        </p>
        <span
          className={`inline-flex items-center gap-1 shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${style.badgeClass}`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${style.dotClass}`} aria-hidden="true" />
          {style.label}
        </span>
      </div>

      {data.activeIncidentCount > 0 && (
        <div
          className={`mb-2 rounded-md border px-2 py-0.5 text-[10px] font-semibold flex items-center justify-between ${
            data.criticalIncidentCount > 0
              ? "bg-rose-50 text-rose-700 border-rose-300"
              : "bg-amber-50 text-amber-800 border-amber-300"
          }`}
        >
          <span>
            {data.activeIncidentCount} active{" "}
            {data.activeIncidentCount === 1 ? "incident" : "incidents"}
          </span>
          {data.criticalIncidentCount > 0 && <span>{data.criticalIncidentCount} crit</span>}
        </div>
      )}

      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
        <div>
          <dt className="text-slate-400">Requests</dt>
          <dd className="font-semibold text-slate-800 tabular-nums">
            {formatNumber(data.requestCount)}
          </dd>
        </div>
        <div>
          <dt className="text-slate-400">Error Rate</dt>
          <dd
            className={`font-semibold tabular-nums ${
              data.errorRate >= 10
                ? "text-rose-600"
                : data.errorRate >= 5
                  ? "text-amber-600"
                  : "text-slate-800"
            }`}
          >
            {formatPercent(data.errorRate)}
          </dd>
        </div>
        <div>
          <dt className="text-slate-400">Avg Latency</dt>
          <dd className="font-medium text-slate-700 tabular-nums">
            {formatDuration(data.averageLatencyMs)}
          </dd>
        </div>
        <div>
          <dt className="text-slate-400">P95 Latency</dt>
          <dd className="font-medium text-slate-700 tabular-nums">
            {formatDuration(data.p95LatencyMs)}
          </dd>
        </div>
      </dl>

      {data.sdkHealth &&
        data.sdkHealth.totalInstances > 0 &&
        (() => {
          const sdkStyle = getSdkStatusStyle(data.sdkHealth.status);
          return (
            <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[10px]">
              <span className="text-slate-500">
                SDK ({data.sdkHealth.reportingInstances}/{data.sdkHealth.totalInstances})
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-medium ${sdkStyle.badgeClass}`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${sdkStyle.dotClass}`}
                  aria-hidden="true"
                />
                {sdkStyle.label}
              </span>
            </div>
          );
        })()}

      {data.sdkHealth &&
        data.sdkHealth.totalInstances > 0 &&
        (() => {
          const sdkStyle = getSdkStatusStyle(data.sdkHealth.status);
          return (
            <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[10px]">
              <span className="text-slate-500">
                SDK ({data.sdkHealth.reportingInstances}/{data.sdkHealth.totalInstances})
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-medium ${sdkStyle.badgeClass}`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${sdkStyle.dotClass}`}
                  aria-hidden="true"
                />
                {sdkStyle.label}
              </span>
            </div>
          );
        })()}

      {data.uptime &&
        data.uptime.totalMonitors > 0 &&
        (() => {
          const upStyle = getUptimeStatusStyle(data.uptime.status);
          return (
            <div className="mt-1.5 flex items-center justify-between text-[10px]">
              <span className="text-slate-500">
                Uptime ({data.uptime.upMonitors}/{data.uptime.totalMonitors})
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-medium ${upStyle.badgeClass}`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${upStyle.dotClass}`}
                  aria-hidden="true"
                />
                {upStyle.label}
              </span>
            </div>
          );
        })()}

      <Handle
        type="source"
        position={Position.Bottom}
        className="!w-2 !h-2 !bg-slate-600 !border-white"
      />
    </div>
  );
}
