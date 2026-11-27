"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { CostControls } from "../../../components/CostControls";
import { RulChart } from "../../../components/RulChart";
import { ScientificChart } from "../../../components/ScientificChart";
import { SpectrumChart } from "../../../components/SpectrumChart";
import { StateCard } from "../../../components/StateCard";
const BearingTwin = dynamic(() => import("../../../components/BearingTwin").then(m=>m.BearingTwin), {ssr:false});
import { apiBase, getJson, Spectrum, State } from "../../../lib/api";

const LAST_CURSOR = 69;

export default function Machine({ params }: { params: { id: string } }) {
  const [cursor, setCursor] = useState(25);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [state, setState] = useState<State>();
  const [timeline, setTimeline] = useState<State[]>([]);
  const [spectrum, setSpectrum] = useState<Spectrum>();
  const [error, setError] = useState("");

  async function loadState(nextCursor = cursor, costs?: Record<string, number>) {
    try {
      const url = costs ? `${apiBase}/decision` : `${apiBase}/machines/${params.id}/state?asof=${nextCursor}`;
      const response = await fetch(url, costs ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ machine_id: params.id, asof: nextCursor, ...costs }) } : undefined);
      if (!response.ok) throw new Error(await response.text());
      setState(await response.json() as State);
      setError("");
    } catch (caught) { setError(String(caught)); }
  }

  useEffect(() => { loadState(cursor); }, [cursor]);
  useEffect(() => { getJson<State[]>(`/machines/${params.id}/timeline`).then(setTimeline).catch(caught => setError(String(caught))); }, [params.id]);
  useEffect(() => { getJson<Spectrum>(`/machines/${params.id}/snapshots/${cursor}/spectrum`).then(setSpectrum).catch(caught => setError(String(caught))); }, [cursor, params.id]);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => setCursor(value => value >= LAST_CURSOR ? (setPlaying(false), LAST_CURSOR) : value + 1), 1000 / speed);
    return () => window.clearInterval(timer);
  }, [playing, speed]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === " ") { event.preventDefault(); setPlaying(value => !value); }
      if (event.key === "ArrowLeft") setCursor(value => Math.max(0, value - 1));
      if (event.key === "ArrowRight") setCursor(value => Math.min(LAST_CURSOR, value + 1));
      if (event.key === "[") setSpeed(value => value === 100 ? 10 : 1);
      if (event.key === "]") setSpeed(value => value === 1 ? 10 : 100);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (error) return <section className="panel error"><h1>Machine unavailable</h1><p>{error}</p></section>;
  if (!state) return <section className="panel">Loading machine state…</section>;
  const visible = timeline.filter(point => point.cursor <= cursor && point.health_index !== null);
  const machineLabel = params.id.replace("synthetic-", "Bearing SIM-");
  return <>
    <p className="eyebrow"><a href="/">Fleet</a> / {machineLabel} / replay detail</p>
    <div className="machine-grid">
      <div>
        <BearingTwin health={state.health_index} cursor={cursor}/>
        <section className="panel controls"><div className="replay-bar"><button aria-label={playing?"Pause replay":"Play replay"} onClick={()=>setPlaying(v=>!v)}>{playing?"Pause":"Play"}</button>{[1,10,100].map(v=><button key={v} className={speed===v?"selected":""} onClick={()=>setSpeed(v)}>{v}×</button>)}<label>Snapshot {cursor}<input aria-label="Global replay cursor" type="range" min="0" max={LAST_CURSOR} value={cursor} onChange={e=>setCursor(Number(e.target.value))}/></label></div><small>Space play/pause · ←/→ step · [ ] speed · evidence is clipped to this cursor</small></section>
        <div className="linked-charts"><ScientificChart title="Health Index · onset and current cursor" points={visible.map(p=>[p.cursor,p.health_index!])} marker={state.onset_cursor??cursor}/><RulChart timeline={timeline} cursor={cursor}/></div>
        <div className="linked-charts"><ScientificChart title="Expected cost · minimum service point" points={state.cost_curve} marker={state.recommended_service_at_hours??undefined}/><SpectrumChart spectrum={spectrum}/></div>
      </div>
      <aside>
        <StateCard state={state}/>
        <section className="panel"><p className="eyebrow">Why this alert</p><p>Status <span className={`status ${state.status.toLowerCase()}`}>{state.status}</span></p><p>Onset: <strong>{state.onset_cursor===null?"not sustained":`snapshot ${state.onset_cursor}`}</strong></p><p>Onset threshold: <strong>{state.onset_threshold?.toFixed(3)??"baseline calibrating"}</strong></p><ul className="evidence-list">{Object.entries(state.evidence).map(([name,value])=><li key={name}>{name.replaceAll("_"," ")}: <strong>{value.toFixed(4)}</strong></li>)}</ul><p>Fault evidence: <strong>{state.localisation?.location??"unresolved"}</strong></p>{Object.entries(state.localisation?.scores??{}).map(([name,value])=><small key={name}>{name.toUpperCase()} normalized excess: {value.toFixed(3)}</small>)}<p className="muted">RUL model: {state.rul_method??"pending baseline"}. Empirical interval coverage is approximate.</p></section>
        <CostControls onChange={costs=>loadState(cursor,costs)}/>
        <section className="panel"><p className="eyebrow">Replay source</p><span className="source-tag">SYNTHETIC · not benchmark data</span><p className="muted">One snapshot equals one simulated operating hour. Bearing geometry and fault location are unresolved.</p><a href={`${apiBase}/machines/${params.id}/export?asof=${cursor}`}>Export current recommendation CSV</a></section>
      </aside>
    </div>
  </>;
}
