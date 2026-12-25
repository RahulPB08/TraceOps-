import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from "recharts";

export function SlowestEndpointsChart({ endpoints }) {
  const topSlow = endpoints.slice(0, 6).map((ep) => {
    const rawLabel = `${ep.method} ${ep.route}`;
    return {
      ...ep,
      label: rawLabel.length > 28 ? `${rawLabel.slice(0, 27)}…` : rawLabel,
      fullLabel: rawLabel
    };
  });

  return (
    <div className="rounded-xl bg-white border border-slate-200 p-4">
      <div className="mb-3">
        <h3 className="text-sm font-semibold text-slate-900">Slowest Endpoints</h3>
        <p className="text-xs text-slate-500">Top endpoints ranked by average latency (ms)</p>
      </div>
      {topSlow.length === 0 ? (
        <div className="h-60 flex items-center justify-center text-sm text-slate-500">
          No endpoint data in this time range.
        </div>
      ) : (
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={topSlow}
              layout="vertical"
              margin={{ top: 4, right: 16, left: 16, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
              <XAxis type="number" tick={{ fontSize: 11, fill: "#64748b" }} unit=" ms" />
              <YAxis
                type="category"
                dataKey="label"
                width={150}
                tick={{ fontSize: 11, fill: "#334155" }}
              />
              <Tooltip
                formatter={(value, name) => [`${value} ms`, name]}
                labelFormatter={(_label, payload) => payload?.[0]?.payload?.fullLabel || _label}
                contentStyle={{
                  borderRadius: "8px",
                  border: "1px solid #e2e8f0",
                  fontSize: "12px"
                }}
              />
              <Bar dataKey="avgLatencyMs" name="Avg Latency" fill="#0f172a" radius={[0, 4, 4, 0]} />
              <Bar dataKey="p95LatencyMs" name="P95 Latency" fill="#64748b" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
