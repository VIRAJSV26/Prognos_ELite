import { getJson, State } from "../lib/api";

type Machine = { id:string; name:string; source_bearing:string; snapshot_count:number; state:State };
const hrs=(v:number|null)=>v===null?"Baseline":`${v.toFixed(1)} h`;
const money=(v:number|null)=>v===null?"—":`₹${Math.round(v).toLocaleString("en-IN")}`;

export default async function Fleet() {
  try {
    const machines=await getJson<Machine[]>("/machines");
    const ranked=[...machines].sort((a,b)=>(a.state.rul_lower_hours??Infinity)-(b.state.rul_lower_hours??Infinity));
    const top=ranked.slice(0,3);
    const alerts=machines.filter(m=>["Alert","Critical"].includes(m.state.status)).length;
    const atRisk=machines.reduce((sum,m)=>sum+(m.state.cost_of_waiting_3_days??0),0);
    return <>
      <div className="fleet-intro"><div><p className="eyebrow">Fleet overview / replay</p><h1>Maintenance decisions, ranked by urgency</h1></div><span className="source-tag">{machines.length} simulated machines</span></div>
      <div className="kpis"><div className="kpi"><span>Machines in replay</span><strong>{machines.length}</strong></div><div className="kpi"><span>Alert or critical</span><strong>{alerts}</strong></div><div className="kpi"><span>3-day delay exposure · illustrative</span><strong>{money(atRisk)}</strong></div></div>
      <p className="eyebrow">Needs attention first</p><div className="attention">{top.map(m=><a className="attention-card" href={`/machines/${m.id}`} key={m.id}><span className={`status ${m.state.status.toLowerCase()}`}>{m.state.status}</span><strong>{m.name}</strong><span className="muted">Lower RUL bound · {hrs(m.state.rul_lower_hours)}</span></a>)}</div>
      <section className="panel table-wrap"><p className="eyebrow">All replay assets · sorted by lower RUL bound</p><table><thead><tr><th>Machine / source</th><th>Status</th><th>Health Index</th><th>RUL window</th><th>Service time</th><th>Delay cost</th></tr></thead><tbody>{ranked.map(m=><tr key={m.id}><td><a href={`/machines/${m.id}`}>{m.name}</a><small>{m.source_bearing}</small></td><td><span className={`status ${m.state.status.toLowerCase()}`}>{m.state.status}</span></td><td>{m.state.health_index?.toFixed(3)??"—"}</td><td>{hrs(m.state.rul_lower_hours)} – {hrs(m.state.rul_upper_hours)}</td><td>{hrs(m.state.recommended_service_at_hours)}</td><td>{money(m.state.cost_of_waiting_3_days)}</td></tr>)}</tbody></table></section>
    </>;
  } catch(error) {
    return <section className="panel error"><h1>Fleet unavailable</h1><p>{String(error)}</p><p>Start both services from the project folder:</p><pre>make seed && make dev</pre><a href="/">Retry fleet request</a></section>;
  }
}
