"use client";
import { useState } from "react";
const defaults = { planned:15000, failure:120000, downtime_per_hour:40000, planned_hours:2, unplanned_hours:12 };
export function CostControls({ onChange }: { onChange:(costs:typeof defaults)=>void }) { const [costs,setCosts]=useState(defaults); return <section className="panel"><p className="eyebrow">What-if costs (illustrative)</p>{Object.entries(costs).map(([key,value]) => <label key={key}>{key.replaceAll("_"," ")} <output>{value}</output><input aria-label={key} type="range" min="0" max={key.includes("hours")?24:500000} step={key.includes("hours")?1:1000} value={value} onChange={e=>{const next={...costs,[key]:Number(e.target.value)};setCosts(next);onChange(next);}}/></label>)}</section>; }
