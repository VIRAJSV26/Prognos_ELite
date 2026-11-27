"use client";

import ReactECharts from "echarts-for-react";
import type { State } from "../lib/api";

export function RulChart({ timeline, cursor }: { timeline: State[]; cursor:number }) {
  const visible = timeline.filter(point => point.cursor <= cursor && point.rul_median_hours !== null);
  const median = visible.map(point => [point.cursor, point.rul_median_hours]);
  const lower = visible.map(point => [point.cursor, point.rul_lower_hours]);
  const upper = visible.map(point => [point.cursor, point.rul_upper_hours]);
  return <section className="panel"><p className="eyebrow">RUL fan - 90% conformal window</p><ReactECharts style={{height:260}} option={{animation:false,tooltip:{trigger:"axis"},legend:{data:["Lower", "Median", "Upper"]},xAxis:{type:"value",name:"Snapshot",max:69},yAxis:{type:"value",name:"Hours"},series:[{name:"Lower",type:"line",data:lower,showSymbol:false,lineStyle:{color:"#0F6E6E",opacity:.25}},{name:"Median",type:"line",data:median,showSymbol:false,lineStyle:{color:"#1B1F23"}},{name:"Upper",type:"line",data:upper,showSymbol:false,lineStyle:{color:"#0F6E6E",opacity:.25},areaStyle:{color:"rgba(15,110,110,.15)"}}]}}/></section>;
}
