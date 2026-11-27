"use client";

import ReactECharts from "echarts-for-react";
import type { Spectrum } from "../lib/api";

export function SpectrumChart({ spectrum }: { spectrum: Spectrum | undefined }) {
  if (!spectrum) return <section className="panel">Loading envelope spectrum…</section>;
  const pairs = spectrum.frequencies_hz.map((frequency, index) => [frequency, spectrum.current_amplitude[index]]);
  const baseline = spectrum.frequencies_hz.map((frequency, index) => [frequency, spectrum.baseline_amplitude[index]]);
  return <section className="panel"><p className="eyebrow">Envelope spectrum: baseline vs current</p><ReactECharts style={{height:280}} option={{animation:false, tooltip:{trigger:"axis"}, legend:{data:["Current", "Baseline"]}, xAxis:{type:"value",name:"Hz",max:2000}, yAxis:{type:"value",name:"Amplitude"}, series:[{name:"Current",type:"line",data:pairs,showSymbol:false,lineStyle:{color:"#0F6E6E"},markLine:{symbol:"none",data:Object.entries(spectrum.fault_frequency_markers_hz).flatMap(([name,frequency])=>[{name,xAxis:frequency},{name:`${name} 2x`,xAxis:frequency*2}])}},{name:"Baseline",type:"line",data:baseline,showSymbol:false,lineStyle:{color:"#5E6770",type:"dashed"}}]}}/></section>;
}
