import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip
} from "recharts";
import { formatShortTime } from "../../utils/format.js";

export function RequestsChart({ points, range }) {
  const data = points.map((p) => ({
    ...p,
    label: formatShortTime(p.timestamp, range)
  }));

  return (
    <div className="rounded-xl bg-white border border-slate-200 p-4">
      <div className="mb-3">
        <h3 className="text-sm font-semibold text-slate-900">Requests Over Time</h3>
        <p className="text-xs text-slate-500">Total incoming API requests per bucket</p>
      </div>
      <div className="h-60 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#64748b" }} minTickGap={24} />
            <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#64748b" }} />
            <Tooltip
              contentStyle={{
                borderRadius: "8px",
                border: "1px solid #e2e8f0",
                fontSize: "12px"
              }}
            />
            <Area
              type="monotone"
              dataKey="requestCount"
              name="Requests"
              stroke="#0f172a"
              fill="#cbd5e1"
              fillOpacity={0.45}
              strokeWidth={2}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
