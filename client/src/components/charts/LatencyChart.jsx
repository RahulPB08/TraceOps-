import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip
} from "recharts";
import { formatShortTime } from "../../utils/format.js";

export function LatencyChart({ points, range }) {
  const data = points.map((p) => ({
    ...p,
    label: formatShortTime(p.timestamp, range)
  }));

  return (
    <div className="rounded-xl bg-white border border-slate-200 p-4">
      <div className="mb-3">
        <h3 className="text-sm font-semibold text-slate-900">Average Latency</h3>
        <p className="text-xs text-slate-500">Mean response time in milliseconds</p>
      </div>
      <div className="h-60 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 4, right: 8, left: -12, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#64748b" }} minTickGap={24} />
            <YAxis tick={{ fontSize: 11, fill: "#64748b" }} unit=" ms" />
            <Tooltip
              formatter={(value) => [`${value} ms`, "Avg Latency"]}
              contentStyle={{
                borderRadius: "8px",
                border: "1px solid #e2e8f0",
                fontSize: "12px"
              }}
            />
            <Line
              type="monotone"
              dataKey="avgLatencyMs"
              name="Avg Latency"
              stroke="#0284c7"
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
