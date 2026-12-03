"use client";

import { useEffect, useState } from "react";

type Passport={name:string;location:string;nameplate:string;photo:string};
const blank:Passport={name:"",location:"",nameplate:"",photo:""};

export function MachinePassport({machineId,status}:{machineId:string;status:string}){
  const [passport,setPassport]=useState(blank);const [tab,setTab]=useState<"details"|"photo">("details");
  useEffect(()=>{const raw=localStorage.getItem(`prognos-passport-${machineId}`);if(raw){try{setPassport({...blank,...JSON.parse(raw)})}catch{localStorage.removeItem(`prognos-passport-${machineId}`)}}},[machineId]);
  function update(next:Passport){setPassport(next);localStorage.setItem(`prognos-passport-${machineId}`,JSON.stringify(next))}
  function photo(file?:File){if(!file)return;const reader=new FileReader();reader.onload=()=>update({...passport,photo:String(reader.result)});reader.readAsDataURL(file)}
  return <section className="panel"><p className="eyebrow">Machine passport · stored in this browser</p><div className="passport-tabs"><button className={tab==="details"?"selected":""} onClick={()=>setTab("details")}>Details</button><button className={tab==="photo"?"selected":""} onClick={()=>setTab("photo")}>Photo & pins</button></div>
    {tab==="details"?<div className="passport-fields">{(["name","location","nameplate"] as const).map(key=><label key={key}>{key}<input value={passport[key]} onChange={e=>update({...passport,[key]:e.target.value})} placeholder={`Add ${key}`}/></label>)}</div>:<><label>Choose a local photo<input type="file" accept="image/*" onChange={e=>photo(e.target.files?.[0])}/></label>{passport.photo?<div className="passport-photo"><img src={passport.photo} alt="User supplied machine photo"/><button className="pin bearing-pin" title={`Bearing status: ${status}`} aria-label={`Bearing status ${status}`}>Bearing · {status}</button><button className="pin motor-pin" title="Motor pin, documentation only" aria-label="Motor component pin">Motor</button></div>:<p className="muted">No photo added. Pins are documentation markers only; no image analysis or reconstruction is performed.</p>}</>}
  </section>;
}
