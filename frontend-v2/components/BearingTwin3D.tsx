"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  ContactShadows,
  Environment,
  Html,
  MeshReflectorMaterial,
  OrbitControls,
} from "@react-three/drei";
import { Bloom, DepthOfField, EffectComposer } from "@react-three/postprocessing";
import { memo, Suspense, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { DISPLAY_SLOW_FACTOR, formatRaceLabel, formatShaftCage, thermalColor, type State } from "@/lib/api";

type TwinProps = {
  state: State;
  health: number | null;
  cursor: number;
  playing: boolean;
  speed: number;
  rmsMultiple: number;
  faultLocation?: string;
  presetName?: string;
  dataSource?: string;
  engineerOpen?: boolean;
  diveIntro?: boolean;
};

type CameraPreset = "iso" | "core" | "axial";

const CAM_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  iso: { pos: [2.4, 1.55, 3.8], target: [0, -0.05, 0] },
  core: { pos: [0.35, 0.35, 2.55], target: [0, 0, 0] },
  axial: { pos: [4.2, 0.45, 0.4], target: [0, 0, 0] },
};

let cachedBrushedTex: THREE.CanvasTexture | null = null;
export function getBrushedMetalTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (cachedBrushedTex) return cachedBrushedTex;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y++) {
    const v = 105 + Math.floor(Math.random() * 55);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, 256, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  cachedBrushedTex = tex;
  return tex;
}

let cachedPitGlowTex: THREE.CanvasTexture | null = null;
function getPitGlowTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (cachedPitGlowTex) return cachedPitGlowTex;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.35, "rgba(255,255,255,0.65)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  cachedPitGlowTex = new THREE.CanvasTexture(c);
  return cachedPitGlowTex;
}

export function makeGroovedRaceGeometry(
  innerR: number,
  outerR: number,
  width: number,
  grooveSide: "inner" | "outer",
  grooveDepth = 0.055,
  radialSegments = 56,
): THREE.LatheGeometry {
  const hw = width / 2;
  const gHalf = width * 0.28;
  const pts: THREE.Vector2[] = [];

  if (grooveSide === "inner") {
    pts.push(new THREE.Vector2(innerR, -hw));
    pts.push(new THREE.Vector2(outerR, -hw));
    pts.push(new THREE.Vector2(outerR, hw));
    pts.push(new THREE.Vector2(innerR, hw));
    pts.push(new THREE.Vector2(innerR, gHalf));
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const y = gHalf - t * 2 * gHalf;
      const r = innerR + Math.sin(t * Math.PI) * grooveDepth;
      pts.push(new THREE.Vector2(r, y));
    }
    pts.push(new THREE.Vector2(innerR, -hw));
  } else {
    pts.push(new THREE.Vector2(innerR, -hw));
    pts.push(new THREE.Vector2(outerR, -hw));
    pts.push(new THREE.Vector2(outerR, -gHalf));
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const y = -gHalf + t * 2 * gHalf;
      const r = outerR - Math.sin(t * Math.PI) * grooveDepth;
      pts.push(new THREE.Vector2(r, y));
    }
    pts.push(new THREE.Vector2(outerR, hw));
    pts.push(new THREE.Vector2(innerR, hw));
    pts.push(new THREE.Vector2(innerR, -hw));
  }

  const geom = new THREE.LatheGeometry(pts, radialSegments);
  geom.rotateZ(Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

/** Lightweight reusable bearing assembly (used in the 3D Fleet Orrery with instanced rollers). */
export function LightweightBearingCore({
  health,
  rpm,
  faultLocation,
  cursor,
  criticalGlow = false,
}: {
  health: number | null;
  rpm?: number;
  faultLocation?: string;
  cursor: number;
  criticalGlow?: boolean;
}) {
  const outerGeom = useMemo(() => makeGroovedRaceGeometry(0.95, 1.18, 0.6, "inner", 0.055, 32), []);
  const innerGeom = useMemo(() => makeGroovedRaceGeometry(0.42, 0.63, 0.6, "outer", 0.055, 32), []);
  const rollerGeom = useMemo(() => new THREE.SphereGeometry(0.165, 16, 16), []);
  const brushed = useMemo(() => getBrushedMetalTexture(), []);

  useEffect(() => {
    return () => {
      outerGeom.dispose();
      innerGeom.dispose();
      rollerGeom.dispose();
    };
  }, [outerGeom, innerGeom, rollerGeom]);

  const innerRef = useRef<THREE.Mesh>(null);
  const cageRef = useRef<THREE.Group>(null);
  const instRef = useRef<THREE.InstancedMesh>(null);
  const pulseRef = useRef<THREE.Mesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const phaseRef = useRef(0);

  const hi = Math.max(0, health ?? 0);
  const tintHex = thermalColor(hi);
  const thermalThree = useMemo(() => new THREE.Color(tintHex), [tintHex]);
  const steelBase = useMemo(() => new THREE.Color("#b4c0ca"), []);
  const metalTint = useMemo(
    () => steelBase.clone().lerp(thermalThree, Math.min(0.86, 0.22 + hi * 0.64)),
    [steelBase, thermalThree, hi],
  );
  const validFault = faultLocation === "bpfo" || faultLocation === "bpfi" || faultLocation === "bsf" ? faultLocation : null;
  const effRpm = rpm && rpm > 0 ? rpm : 0;

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const reduced =
      typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduced && effRpm > 0) {
      phaseRef.current += dt * (effRpm / 60 / DISPLAY_SLOW_FACTOR) * 0.6 * Math.PI * 2;
    }
    const shaftAngle = cursor * 0.45 + phaseRef.current;
    const cageAngle = shaftAngle * 0.4;

    if (innerRef.current) innerRef.current.rotation.x = shaftAngle;
    if (cageRef.current) cageRef.current.rotation.x = cageAngle;

    if (instRef.current) {
      for (let i = 0; i < 10; i++) {
        const ang = (2 * Math.PI * i) / 10;
        dummy.position.set(0, 0.79 * Math.cos(ang), 0.79 * Math.sin(ang));
        dummy.rotation.set(shaftAngle * 2.2, 0, 0);
        dummy.updateMatrix();
        instRef.current.setMatrixAt(i, dummy.matrix);
      }
      instRef.current.instanceMatrix.needsUpdate = true;
    }

    if (pulseRef.current) {
      const show = validFault !== null && hi >= 0.06;
      pulseRef.current.visible = show;
      if (show) {
        const pulse = (Math.abs(shaftAngle * 4) % (2 * Math.PI)) / (2 * Math.PI);
        pulseRef.current.scale.setScalar(0.8 + pulse * 0.7);
      }
    }
  });

  return (
    <group rotation={[0, -0.35, 0]}>
      <mesh geometry={outerGeom}>
        <meshPhysicalMaterial
          color={metalTint}
          metalness={1.0}
          roughness={0.34}
          roughnessMap={brushed ?? undefined}
          bumpMap={brushed ?? undefined}
          bumpScale={0.01}
          clearcoat={0.3}
          emissive={criticalGlow ? thermalThree : "#000000"}
          emissiveIntensity={criticalGlow ? 0.55 : 0}
          toneMapped={!criticalGlow}
        />
      </mesh>
      <mesh ref={innerRef} geometry={innerGeom}>
        <meshPhysicalMaterial
          color={metalTint}
          metalness={1.0}
          roughness={0.32}
          clearcoat={0.3}
        />
      </mesh>
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.4, 0.4, 1.05, 24]} />
        <meshPhysicalMaterial color="#9aa6b2" metalness={1.0} roughness={0.28} />
      </mesh>
      <group ref={cageRef}>
        <mesh rotation={[0, Math.PI / 2, 0]}>
          <torusGeometry args={[0.79, 0.045, 10, 36]} />
          <meshPhysicalMaterial color="#c99b4f" metalness={1.0} roughness={0.32} />
        </mesh>
        <instancedMesh ref={instRef} args={[rollerGeom, undefined, 10]}>
          <meshPhysicalMaterial color={metalTint} metalness={1.0} roughness={0.22} clearcoat={0.4} />
        </instancedMesh>
      </group>
      <mesh ref={pulseRef} position={[0, -0.95, 0]} rotation={[0, Math.PI / 2, 0]} visible={false}>
        <ringGeometry args={[0.09, 0.14, 20]} />
        <meshStandardMaterial color={tintHex} emissive={tintHex} emissiveIntensity={2.1} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

function CameraRig({
  preset,
  controlsRef,
  diveIntro,
  cancelRef,
}: {
  preset: CameraPreset;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  diveIntro: boolean;
  cancelRef: React.MutableRefObject<() => void>;
}) {
  const { camera } = useThree();
  const desiredPos = useRef(new THREE.Vector3(...CAM_PRESETS.iso.pos));
  const desiredTarget = useRef(new THREE.Vector3(...CAM_PRESETS.iso.target));
  const animating = useRef(false);
  const prevPreset = useRef<CameraPreset>(preset);

  useEffect(() => {
    cancelRef.current = () => {
      animating.current = false;
    };
  }, [cancelRef]);

  useEffect(() => {
    if (diveIntro) {
      camera.position.set(0.85, 0.55, 2.05);
      desiredPos.current.set(...CAM_PRESETS.iso.pos);
      desiredTarget.current.set(...CAM_PRESETS.iso.target);
      animating.current = true;
    }
  }, [diveIntro, camera]);

  useEffect(() => {
    if (prevPreset.current === preset) return;
    prevPreset.current = preset;
    desiredPos.current.set(...CAM_PRESETS[preset].pos);
    desiredTarget.current.set(...CAM_PRESETS[preset].target);
    animating.current = true;
  }, [preset]);

  useFrame((_, delta) => {
    if (!animating.current) return;
    const step = Math.min(1, delta * 5.2);
    camera.position.lerp(desiredPos.current, step);
    if (controlsRef.current) {
      controlsRef.current.target.lerp(desiredTarget.current, step);
      controlsRef.current.update();
    }
    if (camera.position.distanceTo(desiredPos.current) < 0.025) {
      animating.current = false;
    }
  });

  return null;
}

function ProceduralAssembly({
  health,
  cursor,
  playing,
  speed,
  rmsMultiple,
  faultLocation,
  rpm,
  rollerCount,
  cutaway,
  exploded,
  showLabels,
}: {
  health: number | null;
  cursor: number;
  playing: boolean;
  speed: number;
  rmsMultiple: number;
  faultLocation?: string;
  rpm: number;
  rollerCount: number;
  cutaway: number;
  exploded: boolean;
  showLabels: boolean;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const skidRef = useRef<THREE.Group>(null);
  const motorRef = useRef<THREE.Group>(null);
  const couplingRef = useRef<THREE.Group>(null);
  const housingRef = useRef<THREE.Group>(null);
  const outerRef = useRef<THREE.Mesh>(null);
  const innerRef = useRef<THREE.Mesh>(null);
  const shaftRef = useRef<THREE.Group>(null);
  const pumpRef = useRef<THREE.Group>(null);
  const cageRef = useRef<THREE.Group>(null);
  const rollerInstRef = useRef<THREE.InstancedMesh>(null);
  const laserAxisRef = useRef<THREE.Mesh>(null);
  const laserMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const pitRef = useRef<THREE.Mesh>(null);
  const pitHaloRef = useRef<THREE.Mesh>(null);
  const pulseRef = useRef<THREE.Mesh>(null);
  const pulseMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const sparkRefs = useRef<Array<THREE.Mesh | null>>([]);

  const phaseRef = useRef(0);
  const smoothCursorRef = useRef(cursor);
  const explodeRef = useRef(0);
  const introProgress = useRef(0);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const propsRef = useRef({ health, cursor, playing, speed, rmsMultiple, faultLocation, cutaway, exploded });
  propsRef.current = { health, cursor, playing, speed, rmsMultiple, faultLocation, cutaway, exploded };

  const clipPlane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 0, -1), 1.4), []);
  const outerRaceGeom = useMemo(() => makeGroovedRaceGeometry(0.95, 1.18, 0.62, "inner", 0.06, 56), []);
  const innerRaceGeom = useMemo(() => makeGroovedRaceGeometry(0.42, 0.63, 0.62, "outer", 0.06, 56), []);
  const rollerGeom = useMemo(() => new THREE.SphereGeometry(0.165, 22, 22), []);
  const brushed = useMemo(() => getBrushedMetalTexture(), []);
  const pitGlowTex = useMemo(() => getPitGlowTexture(), []);

  useEffect(() => {
    return () => {
      outerRaceGeom.dispose();
      innerRaceGeom.dispose();
      rollerGeom.dispose();
    };
  }, [outerRaceGeom, innerRaceGeom, rollerGeom]);

  const hi = Math.max(0, health ?? 0);
  const tintHex = thermalColor(hi);
  const thermalThree = useMemo(() => new THREE.Color(tintHex), [tintHex]);
  const steelBase = useMemo(() => new THREE.Color("#b8c4ce"), []);
  const metalTint = useMemo(
    () => steelBase.clone().lerp(thermalThree, Math.min(0.84, 0.16 + hi * 0.68)),
    [steelBase, thermalThree, hi],
  );

  const validFault = faultLocation === "bpfo" || faultLocation === "bpfi" || faultLocation === "bsf" ? faultLocation : null;
  const showPit = validFault !== null && hi >= 0.06;

  const dRatio = 7.5 / 37.5;
  const ftfRatio = 0.5 * (1 - dRatio);
  const defectRateRatio =
    validFault === "bpfi"
      ? 0.5 * rollerCount * (1 + dRatio)
      : validFault === "bsf"
        ? (1 / (2 * dRatio)) * (1 - dRatio * dRatio)
        : rollerCount * ftfRatio;

  const pitScale = showPit ? Math.min(1.85, 0.55 + hi * 0.88) : 0.001;
  const rollerIndices = useMemo(() => Array.from({ length: rollerCount }, (_, i) => i), [rollerCount]);
  const finAngles = useMemo(() => Array.from({ length: 16 }, (_, i) => (2 * Math.PI * i) / 16), []);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const p = propsRef.current;
    const reduced =
      typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // 0.8s cutaway intro animation on first load
    if (introProgress.current < 1) {
      introProgress.current = reduced ? 1 : Math.min(1, introProgress.current + dt / 0.8);
    }
    const effectiveCutaway = p.cutaway * introProgress.current;
    clipPlane.constant = 1.4 - effectiveCutaway * 1.65;

    smoothCursorRef.current += (p.cursor - smoothCursorRef.current) * Math.min(1, dt * 16);

    if (!reduced && rpm > 0) {
      const baseHz = rpm / 60 / DISPLAY_SLOW_FACTOR;
      const speedScale = p.playing ? Math.min(4, 0.85 + p.speed * 0.15) : 0.45;
      phaseRef.current += dt * baseHz * speedScale * Math.PI * 2;
    }

    const shaftAngle = smoothCursorRef.current * 0.55 + phaseRef.current;
    const cageAngle = shaftAngle * ftfRatio;

    explodeRef.current += ((p.exploded ? 1 : 0) - explodeRef.current) * Math.min(1, dt * 6.5);
    const ex = explodeRef.current;

    if (skidRef.current) skidRef.current.position.y = -0.35 * ex;
    if (motorRef.current) motorRef.current.position.x = -1.25 * ex;
    if (couplingRef.current) {
      couplingRef.current.position.x = -0.68 * ex;
      couplingRef.current.rotation.x = shaftAngle;
    }
    if (housingRef.current) housingRef.current.position.y = 0.58 * ex;
    if (outerRef.current) outerRef.current.position.x = -0.34 * ex;
    if (cageRef.current) {
      cageRef.current.position.x = 0.0;
      cageRef.current.rotation.x = cageAngle;
    }
    if (innerRef.current) {
      innerRef.current.position.x = 0.36 * ex;
      innerRef.current.rotation.x = shaftAngle;
    }
    if (shaftRef.current) {
      shaftRef.current.position.x = 0.78 * ex;
      shaftRef.current.rotation.x = shaftAngle;
    }
    if (pumpRef.current) pumpRef.current.position.x = 1.25 * ex;

    if (laserAxisRef.current && laserMatRef.current) {
      laserAxisRef.current.visible = ex > 0.04;
      laserMatRef.current.opacity = Math.min(0.45, ex * 0.5);
    }

    const pitchR = 0.79 + 0.1 * ex;
    if (rollerInstRef.current) {
      for (let i = 0; i < rollerCount; i++) {
        const ang = (2 * Math.PI * i) / rollerCount;
        dummy.position.set(0, pitchR * Math.cos(ang), pitchR * Math.sin(ang));
        dummy.rotation.set(shaftAngle * 2.4, 0, 0);
        dummy.updateMatrix();
        rollerInstRef.current.setMatrixAt(i, dummy.matrix);
      }
      rollerInstRef.current.instanceMatrix.needsUpdate = true;
    }

    if (rootRef.current) {
      const amp = Math.min(0.05, Math.max(0, p.rmsMultiple - 1) * 0.013);
      if (amp > 0 && !reduced) {
        const t = smoothCursorRef.current * 1.4 + phaseRef.current * 4;
        rootRef.current.position.y = Math.sin(t * 7.1) * amp;
        rootRef.current.position.z = Math.cos(t * 5.7) * amp * 0.7;
      } else {
        rootRef.current.position.set(0, 0, 0);
      }
    }

    const curHi = Math.max(0, p.health ?? 0);
    const activePass = validFault !== null && curHi >= 0.06;
    const passPhase = (Math.abs(shaftAngle * defectRateRatio) % (2 * Math.PI)) / (2 * Math.PI);
    const flash = activePass ? Math.max(0, 1 - passPhase * 3.8) : 0;

    if (pulseRef.current && pulseMatRef.current) {
      pulseRef.current.visible = activePass && flash > 0.04;
      pulseRef.current.scale.setScalar(0.55 + passPhase * 2.2);
      pulseMatRef.current.emissiveIntensity = flash * (2.0 + Math.min(2.6, curHi * 2.1));
      pulseMatRef.current.opacity = Math.min(0.95, flash);
    }

    let px = 0;
    let py = -0.95;
    let pz = 0;
    if (validFault === "bpfo") {
      px = -0.34 * ex;
      py = -0.95;
      pz = 0;
    } else if (validFault === "bpfi") {
      px = 0.36 * ex;
      py = 0.62 * Math.cos(shaftAngle);
      pz = 0.62 * Math.sin(shaftAngle);
    } else if (validFault === "bsf") {
      px = 0;
      py = pitchR * Math.cos(cageAngle);
      pz = pitchR * Math.sin(cageAngle);
    }

    if (pitRef.current && pitHaloRef.current && pulseRef.current) {
      pitRef.current.position.set(px, py, pz);
      pitHaloRef.current.position.set(px, py + (validFault === "bpfo" ? 0.01 : 0), pz);
      pitHaloRef.current.visible = activePass;
      pulseRef.current.position.set(px, py, pz);
    }

    // 5 tiny spark particles bursting outward on defect pulse when HI > 0.6
    const showSparks = activePass && curHi > 0.6 && passPhase < 0.45 && !reduced;
    for (let s = 0; s < 5; s++) {
      const m = sparkRefs.current[s];
      if (!m) continue;
      m.visible = showSparks;
      if (showSparks) {
        const ang = (s / 5) * Math.PI * 2 + cursor;
        const dist = 0.06 + passPhase * 0.45;
        m.position.set(px + Math.cos(ang) * dist, py + Math.abs(Math.sin(ang)) * dist * 0.8, pz + Math.sin(ang) * dist);
        m.scale.setScalar(Math.max(0.2, 1 - passPhase * 2));
      }
    }
  });

  return (
    <group ref={rootRef} rotation={[0, -0.32, 0]}>
      {/* Skid Baseplate */}
      <group ref={skidRef}>
        <mesh position={[0, -1.48, 0]}>
          <boxGeometry args={[5.4, 0.14, 2.3]} />
          <meshPhysicalMaterial color="#14191F" metalness={0.82} roughness={0.44} />
        </mesh>
      </group>

      {/* Motor Stator */}
      <group ref={motorRef}>
        <mesh position={[-1.95, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.74, 0.74, 1.1, 32]} />
          <meshPhysicalMaterial color="#1D242C" metalness={0.85} roughness={0.38} roughnessMap={brushed ?? undefined} />
        </mesh>
        <mesh position={[-1.85, 0.85, 0]}>
          <boxGeometry args={[0.42, 0.28, 0.36]} />
          <meshPhysicalMaterial color="#252E38" metalness={0.8} roughness={0.38} />
        </mesh>
        {finAngles.map((ang, i) => (
          <mesh key={`fin-${i}`} position={[-1.95, 0.77 * Math.cos(ang), 0.77 * Math.sin(ang)]} rotation={[ang, 0, 0]}>
            <boxGeometry args={[0.96, 0.09, 0.03]} />
            <meshPhysicalMaterial color="#252E38" metalness={0.88} roughness={0.35} />
          </mesh>
        ))}
      </group>

      {/* Jaw Coupling */}
      <group ref={couplingRef}>
        <mesh position={[-1.0, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.46, 0.46, 0.26, 24]} />
          <meshPhysicalMaterial color="#8E9BA8" metalness={1.0} roughness={0.28} />
        </mesh>
      </group>

      {/* Cutaway Housing + ICP Accelerometers */}
      <group ref={housingRef}>
        <mesh rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[1.42, 1.42, 0.88, 56, 1, true]} />
          <meshPhysicalMaterial
            color="#26303A"
            metalness={0.86}
            roughness={0.36}
            roughnessMap={brushed ?? undefined}
            side={THREE.DoubleSide}
            clippingPlanes={[clipPlane]}
          />
        </mesh>
        <mesh position={[0, -1.24, 0]}>
          <boxGeometry args={[1.1, 0.36, 2.2]} />
          <meshPhysicalMaterial color="#181F27" metalness={0.78} roughness={0.42} clippingPlanes={[clipPlane]} />
        </mesh>
        {[-0.44, 0.44].map((xPos, i) => (
          <mesh key={i} position={[xPos, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
            <ringGeometry args={[1.18, 1.44, 56]} />
            <meshPhysicalMaterial
              color="#36434F"
              metalness={0.92}
              roughness={0.32}
              side={THREE.DoubleSide}
              clippingPlanes={[clipPlane]}
            />
          </mesh>
        ))}
        {/* Tachometer arc gauge around bearing housing with tick marks and readout */}
        <group position={[0.46, 0, 0]}>
          <mesh rotation={[0, Math.PI / 2, 0]}>
            <ringGeometry args={[1.48, 1.53, 48, 1, -0.4, 3.9]} />
            <meshBasicMaterial color={tintHex} side={THREE.DoubleSide} transparent opacity={0.78} />
          </mesh>
          {Array.from({ length: 11 }, (_, i) => {
            const ang = -0.4 + (i / 10) * 3.9;
            return (
              <mesh
                key={`tach-tick-${i}`}
                position={[0, Math.sin(ang) * 1.54, Math.cos(ang) * 1.54]}
                rotation={[ang, 0, 0]}
              >
                <boxGeometry args={[0.02, 0.015, 0.08]} />
                <meshBasicMaterial color={tintHex} />
              </mesh>
            );
          })}
          <Html position={[0, 1.62, 0]} center distanceFactor={6}>
            <span className="pointer-events-none whitespace-nowrap border border-hairline bg-[#0A0C0F]/90 px-1.5 py-0.5 font-mono text-[10px] text-ink rounded-[2px]">
              {rpm > 0
                ? `${Math.round(rpm).toLocaleString("en-IN")} RPM · display slowed ×${DISPLAY_SLOW_FACTOR}${!playing ? " · RPM at last reading" : ""}`
                : "RPM not recorded"}
            </span>
          </Html>
        </group>
      </group>

      {/* Brushed-Metal Grooved Races with Clearcoat 0.3 */}
      <mesh ref={outerRef} geometry={outerRaceGeom}>
        <meshPhysicalMaterial
          color={metalTint}
          metalness={1.0}
          roughness={0.32}
          roughnessMap={brushed ?? undefined}
          bumpMap={brushed ?? undefined}
          bumpScale={0.012}
          clearcoat={0.3}
          envMapIntensity={1.3}
          emissive={validFault === "bpfo" && showPit ? thermalThree : "#000000"}
          emissiveIntensity={validFault === "bpfo" && showPit ? Math.min(1.5, 0.35 + hi) : 0}
          toneMapped={!(validFault === "bpfo" && showPit)}
        />
        {showLabels && (
          <Html position={[0, 1.18, 0]} center distanceFactor={6}>
            <span className="pointer-events-none whitespace-nowrap border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink rounded-[2px]">
              Outer race
            </span>
          </Html>
        )}
      </mesh>

      <mesh ref={innerRef} geometry={innerRaceGeom}>
        <meshPhysicalMaterial
          color={metalTint}
          metalness={1.0}
          roughness={0.3}
          roughnessMap={brushed ?? undefined}
          bumpMap={brushed ?? undefined}
          bumpScale={0.012}
          clearcoat={0.3}
          envMapIntensity={1.3}
          emissive={validFault === "bpfi" && showPit ? thermalThree : "#000000"}
          emissiveIntensity={validFault === "bpfi" && showPit ? Math.min(1.5, 0.35 + hi) : 0}
          toneMapped={!(validFault === "bpfi" && showPit)}
        />
      </mesh>

      {/* Shaft + Impeller */}
      <group ref={shaftRef}>
        <mesh rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.41, 0.41, 3.85, 36]} />
          <meshPhysicalMaterial color="#B5C0CA" metalness={1.0} roughness={0.28} roughnessMap={brushed ?? undefined} />
        </mesh>
        <mesh position={[1.46, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.84, 0.84, 0.12, 32]} />
          <meshPhysicalMaterial color="#B98A42" metalness={1.0} roughness={0.3} />
        </mesh>
        {Array.from({ length: 6 }, (_, i) => {
          const ang = (2 * Math.PI * i) / 6;
          return (
            <mesh key={`vane-${i}`} position={[1.56, 0.48 * Math.cos(ang), 0.48 * Math.sin(ang)]} rotation={[ang, 0, 0]}>
              <boxGeometry args={[0.16, 0.56, 0.05]} />
              <meshPhysicalMaterial color={metalTint} metalness={1.0} roughness={0.3} />
            </mesh>
          );
        })}
      </group>

      {/* Pump Volute */}
      <group ref={pumpRef}>
        <mesh position={[1.58, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.98, 0.98, 0.56, 32, 1, true]} />
          <meshPhysicalMaterial color="#193A40" metalness={0.78} roughness={0.35} side={THREE.DoubleSide} clippingPlanes={[clipPlane]} />
        </mesh>
      </group>

      {/* Riveted Cage + Instanced Rollers */}
      <group ref={cageRef}>
        {[-0.18, 0.18].map((xPos, idx) => (
          <mesh key={idx} position={[xPos, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
            <torusGeometry args={[0.79, 0.045, 14, 48]} />
            <meshPhysicalMaterial color="#D4A656" metalness={1.0} roughness={0.3} />
          </mesh>
        ))}
        {rollerIndices.map(i => {
          const ang = (2 * Math.PI * (i + 0.5)) / rollerIndices.length;
          return (
            <mesh key={`bar-${i}`} position={[0, 0.79 * Math.cos(ang), 0.79 * Math.sin(ang)]}>
              <boxGeometry args={[0.36, 0.055, 0.055]} />
              <meshPhysicalMaterial color="#D4A656" metalness={1.0} roughness={0.3} />
            </mesh>
          );
        })}
        <instancedMesh ref={rollerInstRef} args={[rollerGeom, undefined, rollerCount]}>
          <meshPhysicalMaterial color={metalTint} metalness={1.0} roughness={0.28} clearcoat={0.35} envMapIntensity={1.4} />
        </instancedMesh>
        {showLabels && (
          <>
            <Html position={[0, 0.85, 0.4]} center distanceFactor={6}>
              <span className="pointer-events-none whitespace-nowrap border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[10px] text-amber rounded-[2px]">
                Cage
              </span>
            </Html>
            <Html position={[0, -0.79, 0.2]} center distanceFactor={6}>
              <span className="pointer-events-none whitespace-nowrap border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink rounded-[2px]">
                Rolling element
              </span>
            </Html>
          </>
        )}
      </group>

      {/* Laser Axis */}
      <mesh ref={laserAxisRef} rotation={[0, 0, Math.PI / 2]} visible={false}>
        <cylinderGeometry args={[0.01, 0.01, 6.2, 8]} />
        <meshBasicMaterial ref={laserMatRef} color="#2DD4BF" transparent opacity={0.4} />
      </mesh>

      {/* Pit Crater + Radial Emissive Spreading Gradient */}
      <mesh ref={pitRef} visible={showPit} scale={[pitScale, pitScale * 0.55, pitScale]}>
        <sphereGeometry args={[0.072, 16, 12]} />
        <meshStandardMaterial color="#1a0705" emissive={tintHex} emissiveIntensity={1.8 + Math.min(1.5, hi)} toneMapped={false} />
        {showLabels && showPit && (
          <Html position={[0, 0.16, 0]} center distanceFactor={5}>
            <span className="pointer-events-none whitespace-nowrap border border-ember bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ember rounded-[2px]">
              Defect ({validFault?.toUpperCase()})
            </span>
          </Html>
        )}
      </mesh>
      <mesh ref={pitHaloRef} visible={showPit} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.55, 0.55]} />
        <meshBasicMaterial
          color={tintHex}
          map={pitGlowTex ?? undefined}
          transparent
          opacity={Math.min(0.85, 0.3 + hi * 0.5)}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Defect Pass Pulse + Spark Burst (HI > 0.6) */}
      <mesh ref={pulseRef} rotation={[0, Math.PI / 2, 0]} visible={false}>
        <ringGeometry args={[0.085, 0.15, 24]} />
        <meshStandardMaterial ref={pulseMatRef} color={tintHex} emissive={tintHex} emissiveIntensity={2.6} toneMapped={false} transparent opacity={0.92} side={THREE.DoubleSide} />
      </mesh>
      {[0, 1, 2, 3, 4].map(s => (
        <mesh
          key={`spark-${s}`}
          ref={el => {
            sparkRefs.current[s] = el;
          }}
          visible={false}
        >
          <sphereGeometry args={[0.018, 6, 6]} />
          <meshStandardMaterial color="#FFD27D" emissive="#FF5A36" emissiveIntensity={3.0} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

/** Auto quality monitor: steps down DOF -> Reflector -> Bloom if FPS drops < 40. */
function QualityGuard({ onDrop }: { onDrop: () => void }) {
  const frames = useRef(0);
  const elapsed = useRef(0);
  useFrame((_, delta) => {
    frames.current += 1;
    elapsed.current += delta;
    if (elapsed.current >= 1.2) {
      const fps = frames.current / elapsed.current;
      frames.current = 0;
      elapsed.current = 0;
      if (fps < 40) onDrop();
    }
  });
  return null;
}

export const BearingTwin3D = memo(function BearingTwin3D({
  state,
  health,
  cursor,
  playing,
  speed,
  rmsMultiple,
  faultLocation,
  presetName = "SKF 6205-2RS",
  dataSource = "SYNTHETIC",
  engineerOpen = false,
  diveIntro = false,
}: TwinProps) {
  const [cutaway, setCutaway] = useState(0.55);
  const [exploded, setExploded] = useState(false);
  const [showLabels, setShowLabels] = useState(false);
  const [camPreset, setCamPreset] = useState<CameraPreset>("iso");
  const [quality, setQuality] = useState<number>(3); // 3=DOF+Reflector+Bloom, 2=Reflector+Bloom, 1=Bloom, 0=Base
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const cancelCamAnimRef = useRef<() => void>(() => {});

  const reducedMotion =
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const zoneText = formatRaceLabel(faultLocation);
  const shaftMeta = formatShaftCage(state);
  const effectiveRpm = state.rpm && state.rpm > 0 ? state.rpm : 0;
  const effectiveRollers = state.roller_count ?? 10;

  return (
    <div className="relative h-full w-full select-none bg-bg">
      <Canvas
        dpr={[1, 1.5]}
        camera={{ position: diveIntro ? [0.85, 0.55, 2.05] : CAM_PRESETS.iso.pos, fov: 38 }}
        gl={{
          antialias: true,
          localClippingEnabled: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.08,
        }}
      >
        <color attach="background" args={["#0A0C0F"]} />
        <ambientLight intensity={0.18} />
        {/* Studio Key + Cool Rim Lights */}
        <directionalLight position={[4, 6, 4]} intensity={1.55} />
        <directionalLight position={[-4, 3, -4]} intensity={0.85} color="#7dd3fc" />

        <Suspense fallback={null}>
          <Environment files="/env/studio.hdr" />
          <CameraRig preset={camPreset} controlsRef={controlsRef} diveIntro={diveIntro} cancelRef={cancelCamAnimRef} />
          <QualityGuard onDrop={() => setQuality(q => Math.max(0, q - 1))} />

          <ProceduralAssembly
            health={health}
            cursor={cursor}
            playing={playing}
            speed={speed}
            rmsMultiple={rmsMultiple}
            faultLocation={faultLocation}
            rpm={effectiveRpm}
            rollerCount={effectiveRollers}
            cutaway={cutaway}
            exploded={exploded}
            showLabels={showLabels}
          />

          {/* Reflective Studio Floor (auto-disabled if quality < 2) */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.56, 0]}>
            <planeGeometry args={[18, 18]} />
            {quality >= 2 ? (
              <MeshReflectorMaterial
                resolution={256}
                blur={[200, 60]}
                mixBlur={0.85}
                mixStrength={0.4}
                roughness={0.68}
                depthScale={0.4}
                minDepthThreshold={0.4}
                maxDepthThreshold={1.4}
                color="#0A0C0F"
                metalness={0.55}
                mirror={0.32}
              />
            ) : (
              <meshStandardMaterial color="#0A0C0F" metalness={0.3} roughness={0.8} />
            )}
          </mesh>

          <ContactShadows frames={1} position={[0, -1.55, 0]} opacity={0.65} scale={10} blur={2.2} far={3.5} />

          <OrbitControls
            ref={controlsRef}
            enableDamping
            dampingFactor={0.07}
            enablePan={false}
            enableZoom
            zoomSpeed={0.95}
            onStart={() => cancelCamAnimRef.current()}
            autoRotate={!reducedMotion}
            autoRotateSpeed={0.35}
            minDistance={1.5}
            maxDistance={18}
          />

          {quality >= 1 && (
            <EffectComposer multisampling={0}>
              <Bloom luminanceThreshold={1.0} mipmapBlur intensity={0.85} />
              {quality >= 3 && !engineerOpen ? (
                <DepthOfField focusDistance={0} focalLength={0.035} bokehScale={1.5} />
              ) : (
                <></>
              )}
            </EffectComposer>
          )}
        </Suspense>
      </Canvas>

      {/* Bottom-left preset, data source, Tachometer RPM & slowed-pulse telemetry */}
      <div className="pointer-events-none absolute bottom-4 left-4 z-10 border border-hairline bg-surface/95 px-3 py-2 font-mono text-[11px] text-ink rounded-[2px]">
        <div className="flex items-center gap-2">
          <span className="text-cool">{dataSource}</span>
          <span className="text-muted">·</span>
          <span>{presetName}</span>
        </div>
        <div className="mt-0.5 text-ink">{shaftMeta.hudLine}</div>
        <div className="mt-0.5 text-muted">
          Zone: <span className="text-ink">{zoneText}</span> · {shaftMeta.slowedLabel} · RMS {rmsMultiple.toFixed(2)}×
        </div>
      </div>

      {/* Top-right tachometer chip, camera presets, cutaway, explode, Label parts */}
      <div className="absolute right-4 top-4 z-10 flex flex-wrap items-center gap-2 border border-hairline bg-surface px-3 py-1.5 text-xs rounded-[2px]">
        <div className="flex items-center gap-1 border-r border-hairline pr-2 font-mono text-[10px]">
          {(["iso", "core", "axial"] as const).map(p => (
            <button
              key={p}
              type="button"
              onClick={() => setCamPreset(p)}
              className={`px-1.5 py-0.5 uppercase rounded-[2px] ${
                camPreset === p ? "bg-cool/15 text-cool" : "text-muted hover:text-ink"
              }`}
            >
              {p}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 font-mono text-[11px] text-muted">
          <span>Cutaway {Math.round(cutaway * 100)}%</span>
          <input
            aria-label="Cutaway section plane"
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={cutaway}
            onChange={e => setCutaway(Number(e.target.value))}
            className="w-20"
          />
        </label>
        <button
          type="button"
          aria-pressed={exploded}
          onClick={() => setExploded(v => !v)}
          className={`border px-2 py-1 font-mono text-[11px] rounded-[2px] ${
            exploded ? "border-cool bg-cool/15 text-cool" : "border-hairline text-ink hover:border-cool"
          }`}
        >
          {exploded ? "Assemble" : "Explode"}
        </button>
        <button
          type="button"
          aria-pressed={showLabels}
          onClick={() => setShowLabels(v => !v)}
          className={`border px-2 py-1 font-mono text-[11px] rounded-[2px] ${
            showLabels ? "border-cool bg-cool/15 text-cool" : "border-hairline text-ink hover:border-cool"
          }`}
        >
          Label parts
        </button>
      </div>
    </div>
  );
});
