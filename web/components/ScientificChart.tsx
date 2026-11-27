"use client";
import ReactECharts from "echarts-for-react";
export function ScientificChart({ title, points, marker }: {title:string;points:[number,number][];marker?:number}) {
  return <section className="panel"><p className="eyebrow">{title}</p><ReactECharts style={{height:260}} option={{animation:false,tooltip:{trigger:"axis"},xAxis:{type:"value",name:"Operating hours"},yAxis:{type:"value"},series:[{type:"line",data:points,showSymbol:false,lineStyle:{color:"#0F6E6E"},markLine:marker===undefined?undefined:{data:[{xAxis:marker}],lineStyle:{type:"dashed"}}}]}}/></section>;
}
