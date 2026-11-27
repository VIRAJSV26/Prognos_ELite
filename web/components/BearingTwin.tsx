"use client";

import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { Suspense } from "react";

type Geometry = { bore_mm:number; outer_diameter_mm:number; roller_count:number; pitch_diameter_mm:number; contact_angle_deg:number; rpm?:number; preset:string };

function Bearing({ geometry, health, cursor }: {geometry:Geometry;health:number|null;cursor:number}) {
  const scale=2/geometry.outer_diameter_mm;
  const outer=(geometry.outer_diameter_mm/2)*scale;
  const bore=(geometry.bore_mm/2)*scale;
  const pitch=(geometry.pitch_diameter_mm/2)*scale;
  const roller=(outer-bore)*.105;
  const color=health!==null&&health>.75?"#df654f":health!==null&&health>.4?"#d8a24b":"#58aaa1";
  const rotation=geometry.rpm ? cursor*geometry.rpm*2*Math.PI/60 : 0;
  return <group rotation={[0,0,rotation]}>
    <mesh><torusGeometry args={[outer-roller*.45,roller*.7,18,96]}/><meshStandardMaterial color="#81918c" metalness={.72} roughness={.28}/></mesh>
    <mesh><torusGeometry args={[bore+roller*.45,roller*.7,18,96]}/><meshStandardMaterial color="#c2cdc7" metalness={.78} roughness={.24}/></mesh>
    <mesh><torusGeometry args={[pitch,roller*.22,8,96]}/><meshStandardMaterial color="#596a65" metalness={.5} roughness={.4}/></mesh>
    {Array.from({length:geometry.roller_count},(_,i)=>{const angle=2*Math.PI*i/geometry.roller_count;return <mesh key={i} position={[pitch*Math.cos(angle),pitch*Math.sin(angle),0]}><sphereGeometry args={[roller,20,16]}/><meshStandardMaterial color={color} emissive={color} emissiveIntensity={health!==null&&health>.5?.35:.08} metalness={.35} roughness={.3}/></mesh>})}
  </group>;
}

export function BearingTwin({health,cursor,rpm}:{health:number|null;cursor:number;rpm?:number}) {
  // Dimensions are normalized illustrative geometry until verified dataset metadata is installed.
  const geometry:Geometry={bore_mm:20,outer_diameter_mm:52,roller_count:8,pitch_diameter_mm:36,contact_angle_deg:0,rpm,preset:"Generic illustrative"};
  return <section className="panel twin twin-3d" aria-label="Interactive 3D bearing twin">
    <span className="twin-label">3D bearing twin · {geometry.preset}</span>
    <Canvas camera={{position:[0,0,5.4],fov:42}}><color attach="background" args={["#28353c"]}/><ambientLight intensity={1.1}/><directionalLight position={[3,3,4]} intensity={2}/><Suspense fallback={null}><Bearing geometry={geometry} health={health} cursor={cursor}/><OrbitControls enablePan={false} minDistance={3} maxDistance={8}/></Suspense></Canvas>
    <span className="twin-data">cursor {cursor} · {rpm?`${rpm} RPM`:"RPM unavailable"} · geometry illustrative · location unresolved</span>
  </section>;
}
