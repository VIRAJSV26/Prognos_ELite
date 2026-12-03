"use client";

import ReactECharts from "echarts-for-react";
import type { State } from "../lib/api";

export function RulChart({ timeline, cursor }: { timeline: State[]; cursor: number }) {
  const visible = timeline.filter(point => point.cursor <= cursor && point.rul_median_hours !== null);
  const hours = visible.map(point => point.asof_hours ?? point.cursor);
  const lower = visible.map((point, idx) => [hours[idx], Number((point.rul_lower_hours ?? 0).toFixed(2))]);
  const median = visible.map((point, idx) => [hours[idx], Number((point.rul_median_hours ?? 0).toFixed(2))]);
  const bandHeight = visible.map((point, idx) => [
    hours[idx],
    Number(Math.max(0, (point.rul_upper_hours ?? 0) - (point.rul_lower_hours ?? 0)).toFixed(2)),
  ]);
  const upper = visible.map((point, idx) => [hours[idx], Number((point.rul_upper_hours ?? 0).toFixed(2))]);
  const maxY = Math.max(20, ...upper.map(p => p[1])) * 1.1;

  return (
    <section className="panel">
      <p className="eyebrow">RUL fan · 90% conformal window (narrows toward failure)</p>
      <ReactECharts
        style={{ height: 270 }}
        option={{
          animation: false,
          grid: { left: 54, right: 20, top: 36, bottom: 42 },
          tooltip: {
            trigger: "axis",
            formatter: (params: Array<{ seriesName: string; value: [number, number] }>) => {
              if (!params?.length) return "";
              const h = params[0].value[0];
              const idx = hours.indexOf(h);
              if (idx < 0) return "";
              return `Hour ${h}<br/>Upper: ${upper[idx][1]} h<br/>Median: ${median[idx][1]} h<br/>Lower: ${lower[idx][1]} h`;
            },
          },
          legend: { data: ["Lower", "Median", "Upper"], top: 0 },
          xAxis: {
            type: "value",
            name: "Operating hours",
            nameLocation: "middle",
            nameGap: 26,
            min: 0,
            max: 69,
          },
          yAxis: {
            type: "value",
            name: "Remaining hours",
            min: 0,
            max: Math.ceil(maxY / 5) * 5,
          },
          series: [
            {
              name: "Lower",
              type: "line",
              stack: "conformal-band",
              data: lower,
              showSymbol: false,
              lineStyle: { color: "#0F6E6E", width: 1.2, type: "dashed", opacity: 0.7 },
              areaStyle: { opacity: 0 },
            },
            {
              name: "90% Band",
              type: "line",
              stack: "conformal-band",
              data: bandHeight,
              showSymbol: false,
              lineStyle: { opacity: 0 },
              areaStyle: { color: "rgba(15, 110, 110, 0.16)" },
              tooltip: { show: false },
            },
            {
              name: "Upper",
              type: "line",
              data: upper,
              showSymbol: false,
              lineStyle: { color: "#0F6E6E", width: 1.2, type: "dashed", opacity: 0.7 },
            },
            {
              name: "Median",
              type: "line",
              data: median,
              showSymbol: false,
              lineStyle: { color: "#1B1F23", width: 2.4 },
            },
          ],
        }}
      />
    </section>
  );
}
