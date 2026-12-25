import {
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip
} from "recharts";

const BUCKET_COLORS = {
  "2xx": "#10b981",
  "3xx": "#0ea5e9",
  "4xx": "#f59e0b",
  "5xx": "#e11d48"
};

export function StatusDistributionChart({ distribution }) {
  return (
    <div className="rounded-xl bg-white border border-slate-200 p-4">
      <div className="mb-3">
        <h3 className="text-sm font-semibold text-slate-900">Status Distribution</h3>
        <p className="text-xs text-slate-500">Breakdown by HTTP status class</p>
      </div>
      <div className="h-60 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={distribution} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="bucket" tick={{ fontSize: 12, fill: "#334155" }} />
            <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#64748b" }} />
            <Tooltip
              contentStyle={{
                borderRadius: "8px",
                border: "1px solid #e2e8f0",
                fontSize: "12px"
              }}
            />
            <Bar dataKey="count" name="Requests" radius={[4, 4, 0, 0]}>
              {distribution.map((entry) => (
                <Cell key={entry.bucket} fill={BUCKET_COLORS[entry.bucket] || "#64748b"} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
