"use client";

import {
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";
import type { Probe } from "../lib/schema";
import { probePoints } from "../lib/presentation";

const axis = { fill: "var(--muted)", fontSize: 11 };
const time = (value: number) =>
  new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export default function LatencyChart({ items }: { items: Probe[] }) {
  const data = probePoints(items);
  const latest = data.at(-1);
  return (
    <figure className="chart" aria-label="Recent probe response times">
      <div className="chart-canvas">
        <ResponsiveContainer width="100%" height={220} minWidth={0}>
          <LineChart data={data} margin={{ top: 16, left: 3, right: 22, bottom: 4 }}>
            <CartesianGrid vertical={false} stroke="var(--grid)" strokeDasharray="3 4" />
            <XAxis
              dataKey="time"
              tickFormatter={time}
              tick={axis}
              minTickGap={45}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={axis}
              width={57}
              axisLine={false}
              tickLine={false}
              unit=" ms"
              allowDecimals={false}
            />
            <Tooltip
              labelFormatter={(value) => time(Number(value))}
              contentStyle={{
                background: "var(--panel)",
                color: "var(--text)",
                border: "1px solid var(--stroke)",
                borderRadius: 8,
              }}
            />
            <Legend iconType="plainline" wrapperStyle={{ fontSize: 12, color: "var(--muted)" }} />
            <Line
              name="Request"
              type="monotone"
              dataKey="request"
              stroke="var(--chart-a)"
              strokeWidth={2}
              dot={data.length <= 1}
              activeDot={{ r: 4 }}
              isAnimationActive={false}
              unit=" ms"
            />
            <Line
              name="Readiness"
              type="monotone"
              dataKey="ready"
              stroke="var(--chart-b)"
              strokeWidth={2}
              dot={data.length <= 1}
              activeDot={{ r: 4 }}
              isAnimationActive={false}
              unit=" ms"
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <figcaption>
        {data.length} recent probe {data.length === 1 ? "sample" : "samples"}. Latest request{" "}
        {latest?.request == null ? "unavailable" : latest.request + " ms"} · readiness{" "}
        {latest?.ready == null ? "unavailable" : latest.ready + " ms"}.
      </figcaption>
    </figure>
  );
}
