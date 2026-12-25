import { Pause, Play, RefreshCw, Radio } from "lucide-react";
import { useRealtimeMonitoring } from "../../context/RealtimeMonitoringContext.jsx";

const STATUS_META = {
  connected: {
    label: "Live",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dotClass: "bg-emerald-500 animate-pulse"
  },
  connecting: {
    label: "Connecting...",
    className: "bg-sky-50 text-sky-700 border-sky-200",
    dotClass: "bg-sky-500"
  },
  reconnecting: {
    label: "Reconnecting...",
    className: "bg-amber-50 text-amber-800 border-amber-200",
    dotClass: "bg-amber-500"
  },
  paused: {
    label: "Paused",
    className: "bg-slate-100 text-slate-600 border-slate-300",
    dotClass: "bg-slate-400"
  },
  unauthorized: {
    label: "Session expired",
    className: "bg-rose-50 text-rose-700 border-rose-200",
    dotClass: "bg-rose-500"
  },
  error: {
    label: "Stream error",
    className: "bg-rose-50 text-rose-700 border-rose-200",
    dotClass: "bg-rose-500"
  },
  disconnected: {
    label: "Disconnected",
    className: "bg-slate-50 text-slate-500 border-slate-200",
    dotClass: "bg-slate-300"
  }
};

export function LiveStatusIndicator() {
  const ctx = useRealtimeMonitoring();
  if (!ctx) return null;

  const { connectionStatus, pause, resume, reconnect } = ctx;
  const meta = STATUS_META[connectionStatus] || STATUS_META.disconnected;
  const isPaused = connectionStatus === "paused";
  const canReconnect = connectionStatus === "disconnected" || connectionStatus === "error";

  return (
    <div className="inline-flex items-center gap-1" aria-live="polite">
      <span
        className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium ${meta.className}`}
      >
        <Radio className="w-3 h-3" aria-hidden="true" />
        <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} aria-hidden="true" />
        <span>{meta.label}</span>
      </span>

      {connectionStatus === "connected" && (
        <button
          type="button"
          onClick={pause}
          aria-label="Pause live updates"
          title="Pause live updates"
          className="p-1 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
        >
          <Pause className="w-3 h-3" />
        </button>
      )}
      {isPaused && (
        <button
          type="button"
          onClick={resume}
          aria-label="Resume live updates"
          title="Resume live updates"
          className="p-1 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
        >
          <Play className="w-3 h-3" />
        </button>
      )}
      {canReconnect && (
        <button
          type="button"
          onClick={reconnect}
          aria-label="Reconnect live stream"
          title="Reconnect live stream"
          className="p-1 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
        >
          <RefreshCw className="w-3 h-3" />
        </button>
      )}
    </div>
  );
}
