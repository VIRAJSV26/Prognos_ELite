"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, Environment, OrbitControls } from "@react-three/drei";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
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
};

type CameraPreset = "iso" | "core" | "axial";

const CAM_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  iso: { pos: [2.4, 1.55, 3.8], target: [0, -0.05, 0] },
  core: { pos: [0.35, 0.35, 2.55], target: [0, 0, 0] },
  axial: { pos: [4.2, 0.45, 0.4], target: [0, 0, 0] },
};

function makeGroovedRaceGeometry(
  innerR: number,
  outerR: number,
  width: number,
  grooveSide: "inner" | "outer",
  grooveDepth = 0.055,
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
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const y = gHalf - t * 2 * gHalf;
      const r = innerR + Math.sin(t * Math.PI) * grooveDepth;
      pts.push(new THREE.Vector2(r, y));
    }
    pts.push(new THREE.Vector2(innerR, -hw));
  } else {
    pts.push(new THREE.Vector2(innerR, -hw));
    pts.push(new THREE.Vector2(outerR, -hw));
    pts.push(new THREE.Vector2(outerR, -gHalf));
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const y = -gHalf + t * 2 * gHalf;
      const r = outerR - Math.sin(t * Math.PI) * grooveDepth;
      pts.push(new THREE.Vector2(r, y));
    }
    pts.push(new THREE.Vector2(outerR, hw));
    pts.push(new THREE.Vector2(innerR, hw));
    pts.push(new THREE.Vector2(innerR, -hw));
  }

  const geom = new THREE.LatheGeometry(pts, 72);
  geom.rotateZ(Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

function CameraRig({ preset, controlsRef }: { preset: CameraPreset; controlsRef: React.RefObject<OrbitControlsImpl | null> }) {
  const { camera } = useThree();
  const desiredPos = useRef(new THREE.Vector3(...CAM_PRESETS.iso.pos));
  const desiredTarget = useRef(new THREE.Vector3(...CAM_PRESETS.iso.target));
  const animating = useRef(false);

  useEffect(() => {
    desiredPos.current.set(...CAM_PRESETS[preset].pos);
    desiredTarget.current.set(...CAM_PRESETS[preset].target);
    animating.current = true;
  }, [preset]);

  useFrame((_, delta) => {
    if (!animating.current) return;
    const step = Math.min(1, delta * 6);
    camera.position.lerp(desiredPos.current, step);
    if (controlsRef.current) {
      controlsRef.current.target.lerp(desiredTarget.current, step);
      controlsRef.current.update();
    }
    if (camera.position.distanceTo(desiredPos.current) < 0.02) {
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
}) {
  const rootRef = useRef<THREE.Group>(null);
  const skidRef = useRef<THREE.Group>(null);
  const motorRef = useRef<THREE.Group>(null);
  const couplingRef = useRef<THREE.Group>(null);
  const housingRef = useRef<THREE.Group>(null);
  const sealLeftRef = useRef<THREE.Mesh>(null);
  const sealRightRef = useRef<THREE.Mesh>(null);
  const outerRef = useRef<THREE.Mesh>(null);
  const innerRef = useRef<THREE.Mesh>(null);
  const shaftRef = useRef<THREE.Group>(null);
  const pumpRef = useRef<THREE.Group>(null);
  const cageRef = useRef<THREE.Group>(null);
  const rollerRefs = useRef<Array<THREE.Mesh | null>>([]);
  const laserAxisRef = useRef<THREE.Mesh>(null);
  const laserMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const pitRef = useRef<THREE.Mesh>(null);
  const pulseRef = useRef<THREE.Mesh>(null);
  const pulseMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const phaseRef = useRef(0);
  const smoothCursorRef = useRef(cursor);
  const explodeRef = useRef(0);

  const propsRef = useRef({ health, cursor, playing, speed, rmsMultiple, faultLocation, cutaway, exploded });
  propsRef.current = { health, cursor, playing, speed, rmsMultiple, faultLocation, cutaway, exploded };

  const clipPlane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 0, -1), 0.15), []);
  const outerRaceGeom = useMemo(() => makeGroovedRaceGeometry(0.95, 1.18, 0.62, "inner", 0.06), []);
  const innerRaceGeom = useMemo(() => makeGroovedRaceGeometry(0.42, 0.63, 0.62, "outer", 0.06), []);

  useEffect(() => {
    return () => {
      outerRaceGeom.dispose();
      innerRaceGeom.dispose();
    };
  }, [outerRaceGeom, innerRaceGeom]);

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
  const finAngles = useMemo(() => Array.from({ length: 18 }, (_, i) => (2 * Math.PI * i) / 18), []);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const p = propsRef.current;
    const reduced =
      typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    clipPlane.constant = 1.4 - p.cutaway * 1.65;
    smoothCursorRef.current += (p.cursor - smoothCursorRef.current) * Math.min(1, dt * 16);

    // Slowed continuous shaft revolution (rpm/60 / DISPLAY_SLOW_FACTOR) so defect passes are human-readable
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
    if (sealLeftRef.current) sealLeftRef.current.position.x = -0.34 - 0.36 * ex;
    if (sealRightRef.current) sealRightRef.current.position.x = 0.34 + 0.36 * ex;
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
    for (let i = 0; i < rollerIndices.length; i++) {
      const m = rollerRefs.current[i];
      if (!m) continue;
      const ang = (2 * Math.PI * i) / rollerIndices.length;
      m.position.set(0, pitchR * Math.cos(ang), pitchR * Math.sin(ang));
      m.rotation.x = shaftAngle * 2.4;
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

    if (pitRef.current && pulseRef.current) {
      if (validFault === "bpfo") {
        pitRef.current.position.set(-0.34 * ex, -0.95, 0);
        pulseRef.current.position.set(-0.34 * ex, -0.94, 0);
      } else if (validFault === "bpfi") {
        pitRef.current.position.set(0.36 * ex, 0.62 * Math.cos(shaftAngle), 0.62 * Math.sin(shaftAngle));
        pulseRef.current.position.set(0.36 * ex, 0.63 * Math.cos(shaftAngle), 0.63 * Math.sin(shaftAngle));
      } else if (validFault === "bsf") {
        pitRef.current.position.set(0, pitchR * Math.cos(cageAngle), pitchR * Math.sin(cageAngle));
        pulseRef.current.position.set(0, pitchR * Math.cos(cageAngle), pitchR * Math.sin(cageAngle));
      }
    }
  });

  return (
    <group ref={rootRef} rotation={[0, -0.32, 0]}>
      {/* T-Slotted Steel Skid Baseplate & Anchor Bolts */}
      <group ref={skidRef}>
        <mesh receiveShadow position={[0, -1.48, 0]}>
          <boxGeometry args={[5.4, 0.14, 2.3]} />
          <meshPhysicalMaterial color="#14191F" metalness={0.82} roughness={0.44} />
        </mesh>
        {[-2.4, -0.9, 0.9, 2.4].map((bx, i) =>
          [-0.92, 0.92].map((bz, j) => (
            <mesh key={`bolt-${i}-${j}`} position={[bx, -1.38, bz]} castShadow>
              <cylinderGeometry args={[0.06, 0.06, 0.12, 6]} />
              <meshPhysicalMaterial color="#6e7985" metalness={0.95} roughness={0.28} />
            </mesh>
          )),
        )}
      </group>

      {/* Ribbed Induction Motor Stator (left) */}
      <group ref={motorRef}>
        <mesh position={[-1.95, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow receiveShadow>
          <cylinderGeometry args={[0.74, 0.74, 1.1, 36]} />
          <meshPhysicalMaterial color="#1D242C" metalness={0.85} roughness={0.38} />
        </mesh>
        <mesh position={[-2.58, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.56, 0.72, 0.24, 32]} />
          <meshPhysicalMaterial color="#161C22" metalness={0.82} roughness={0.42} />
        </mesh>
        <mesh position={[-1.85, 0.85, 0]} castShadow>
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

      {/* Flanged Jaw Coupling + Thermal Spider Insert */}
      <group ref={couplingRef}>
        <mesh position={[-1.12, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.48, 0.48, 0.14, 28]} />
          <meshPhysicalMaterial color="#8E9BA8" metalness={1.0} roughness={0.24} />
        </mesh>
        <mesh position={[-1.0, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.44, 0.44, 0.09, 12]} />
          <meshPhysicalMaterial color={tintHex} metalness={0.2} roughness={0.55} />
        </mesh>
        <mesh position={[-0.88, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.48, 0.48, 0.14, 28]} />
          <meshPhysicalMaterial color="#8E9BA8" metalness={1.0} roughness={0.24} />
        </mesh>
      </group>

      {/* Dual Labyrinth Grease Seals */}
      <mesh ref={sealLeftRef} position={[-0.34, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
        <torusGeometry args={[0.52, 0.06, 14, 48]} />
        <meshPhysicalMaterial color="#2C3540" metalness={0.7} roughness={0.38} />
      </mesh>
      <mesh ref={sealRightRef} position={[0.34, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
        <torusGeometry args={[0.52, 0.06, 14, 48]} />
        <meshPhysicalMaterial color="#2C3540" metalness={0.7} roughness={0.38} />
      </mesh>

      {/* Cutaway Split Pillow-Block Housing + Dual ICP Vibration Probes */}
      <group ref={housingRef}>
        <mesh castShadow receiveShadow rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[1.42, 1.42, 0.88, 64, 1, true]} />
          <meshPhysicalMaterial
            color="#26303A"
            metalness={0.86}
            roughness={0.34}
            side={THREE.DoubleSide}
            clippingPlanes={[clipPlane]}
            clipShadows
          />
        </mesh>
        <mesh receiveShadow position={[0, -1.24, 0]}>
          <boxGeometry args={[1.1, 0.36, 2.2]} />
          <meshPhysicalMaterial color="#181F27" metalness={0.78} roughness={0.42} clippingPlanes={[clipPlane]} />
        </mesh>
        {[-0.44, 0.44].map((xPos, i) => (
          <mesh key={i} position={[xPos, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
            <ringGeometry args={[1.18, 1.44, 64]} />
            <meshPhysicalMaterial
              color="#36434F"
              metalness={0.92}
              roughness={0.3}
              side={THREE.DoubleSide}
              clippingPlanes={[clipPlane]}
            />
          </mesh>
        ))}
        {/* Vertical & Horizontal ICP Accelerometer Probes */}
        <group position={[0, 1.48, 0]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.075, 0.085, 0.24, 16]} />
            <meshPhysicalMaterial color="#CDD6DF" metalness={1.0} roughness={0.18} />
          </mesh>
          <mesh position={[0, 0.14, 0]}>
            <cylinderGeometry args={[0.045, 0.045, 0.08, 12]} />
            <meshStandardMaterial color={tintHex} emissive={tintHex} emissiveIntensity={0.6 + hi * 0.6} />
          </mesh>
        </group>
        <group position={[0, 0, -1.48]} rotation={[Math.PI / 2, 0, 0]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.075, 0.085, 0.24, 16]} />
            <meshPhysicalMaterial color="#CDD6DF" metalness={1.0} roughness={0.18} />
          </mesh>
          <mesh position={[0, -0.14, 0]}>
            <cylinderGeometry args={[0.045, 0.045, 0.08, 12]} />
            <meshStandardMaterial color={tintHex} emissive={tintHex} emissiveIntensity={0.6 + hi * 0.6} />
          </mesh>
        </group>
      </group>

      {/* LatheGeometry Grooved Outer Race + Load-Zone Arc */}
      <mesh ref={outerRef} geometry={outerRaceGeom} castShadow receiveShadow>
        <meshPhysicalMaterial
          color={metalTint}
          metalness={1.0}
          roughness={0.26}
          clearcoat={0.35}
          envMapIntensity={1.35}
          emissive={validFault === "bpfo" && showPit ? thermalThree : "#000000"}
          emissiveIntensity={validFault === "bpfo" && showPit ? Math.min(1.6, 0.35 + hi * 1.1) : 0}
          toneMapped={!(validFault === "bpfo" && showPit)}
        />
      </mesh>

      {/* LatheGeometry Grooved Inner Race */}
      <mesh ref={innerRef} geometry={innerRaceGeom} castShadow receiveShadow>
        <meshPhysicalMaterial
          color={metalTint}
          metalness={1.0}
          roughness={0.24}
          clearcoat={0.35}
          envMapIntensity={1.35}
          emissive={validFault === "bpfi" && showPit ? thermalThree : "#000000"}
          emissiveIntensity={validFault === "bpfi" && showPit ? Math.min(1.6, 0.35 + hi * 1.1) : 0}
          toneMapped={!(validFault === "bpfi" && showPit)}
        />
      </mesh>

      {/* Stepped Shaft + Centrifugal Impeller & Pump Volute Ring */}
      <group ref={shaftRef}>
        <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.41, 0.41, 3.85, 48]} />
          <meshPhysicalMaterial color="#B5C0CA" metalness={1.0} roughness={0.22} envMapIntensity={1.3} />
        </mesh>
        {/* Bronze 6-Vane Centrifugal Impeller */}
        <mesh position={[1.46, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.84, 0.84, 0.12, 40]} />
          <meshPhysicalMaterial color="#B98A42" metalness={1.0} roughness={0.25} />
        </mesh>
        {Array.from({ length: 6 }, (_, i) => {
          const ang = (2 * Math.PI * i) / 6;
          return (
            <mesh key={`vane-${i}`} position={[1.56, 0.48 * Math.cos(ang), 0.48 * Math.sin(ang)]} rotation={[ang, 0, 0]}>
              <boxGeometry args={[0.16, 0.56, 0.05]} />
              <meshPhysicalMaterial color={metalTint} metalness={1.0} roughness={0.26} />
            </mesh>
          );
        })}
      </group>

      {/* Pump Volute Shell (right) */}
      <group ref={pumpRef}>
        <mesh position={[1.58, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.98, 0.98, 0.56, 40, 1, true]} />
          <meshPhysicalMaterial
            color="#193A40"
            metalness={0.78}
            roughness={0.34}
            side={THREE.DoubleSide}
            clippingPlanes={[clipPlane]}
          />
        </mesh>
        <mesh position={[1.58, 1.15, 0]} castShadow>
          <cylinderGeometry args={[0.24, 0.24, 0.45, 24]} />
          <meshPhysicalMaterial color="#1E454C" metalness={0.8} roughness={0.34} />
        </mesh>
      </group>

      {/* Riveted Brass Cage + Mirror-Chrome Rollers */}
      <group ref={cageRef}>
        {[-0.18, 0.18].map((xPos, idx) => (
          <mesh key={idx} position={[xPos, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
            <torusGeometry args={[0.79, 0.045, 16, 64]} />
            <meshPhysicalMaterial color="#D4A656" metalness={1.0} roughness={0.28} />
          </mesh>
        ))}
        {rollerIndices.map(i => {
          const ang = (2 * Math.PI * (i + 0.5)) / rollerIndices.length;
          return (
            <mesh key={`bar-${i}`} position={[0, 0.79 * Math.cos(ang), 0.79 * Math.sin(ang)]}>
              <boxGeometry args={[0.36, 0.055, 0.055]} />
              <meshPhysicalMaterial color="#D4A656" metalness={1.0} roughness={0.28} />
            </mesh>
          );
        })}
        {rollerIndices.map(i => {
          const ang = (2 * Math.PI * i) / rollerIndices.length;
          return (
            <mesh
              key={`roller-${i}`}
              ref={el => {
                rollerRefs.current[i] = el;
              }}
              position={[0, 0.79 * Math.cos(ang), 0.79 * Math.sin(ang)]}
              castShadow
            >
              <sphereGeometry args={[0.165, 24, 24]} />
              <meshPhysicalMaterial
                color={metalTint}
                metalness={1.0}
                roughness={0.16}
                clearcoat={0.6}
                envMapIntensity={1.45}
                emissive={validFault === "bsf" && i === 0 && showPit ? thermalThree : "#000000"}
                emissiveIntensity={validFault === "bsf" && i === 0 && showPit ? Math.min(1.6, 0.35 + hi) : 0}
                toneMapped={!(validFault === "bsf" && i === 0 && showPit)}
              />
            </mesh>
          );
        })}
      </group>

      {/* Exploded Laser Alignment Axis */}
      <mesh ref={laserAxisRef} rotation={[0, 0, Math.PI / 2]} visible={false}>
        <cylinderGeometry args={[0.01, 0.01, 6.2, 8]} />
        <meshBasicMaterial ref={laserMatRef} color="#2DD4BF" transparent opacity={0.4} />
      </mesh>

      {/* Diagnosed Wear Pit */}
      <mesh ref={pitRef} visible={showPit} scale={[pitScale, pitScale * 0.55, pitScale]}>
        <sphereGeometry args={[0.072, 16, 12]} />
        <meshStandardMaterial
          color="#1a0705"
          emissive={tintHex}
          emissiveIntensity={1.8 + Math.min(1.5, hi)}
          toneMapped={false}
        />
      </mesh>

      {/* Bloom-Enabled Defect Pass Pulse Ring */}
      <mesh ref={pulseRef} rotation={[0, Math.PI / 2, 0]} visible={false}>
        <ringGeometry args={[0.085, 0.15, 28]} />
        <meshStandardMaterial
          ref={pulseMatRef}
          color={tintHex}
          emissive={tintHex}
          emissiveIntensity={2.6}
          toneMapped={false}
          transparent
          opacity={0.92}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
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
}: TwinProps) {
  const [cutaway, setCutaway] = useState(0.55);
  const [exploded, setExploded] = useState(false);
  const [camPreset, setCamPreset] = useState<CameraPreset>("iso");
  const controlsRef = useRef<OrbitControlsImpl>(null);

  const reducedMotion =
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const zoneText = formatRaceLabel(faultLocation);
  const shaftMeta = formatShaftCage(state);
  const effectiveRpm = state.rpm && state.rpm > 0 ? state.rpm : 0;
  const effectiveRollers = state.roller_count ?? 10;

  return (
    <div className="relative h-full w-full select-none bg-bg">
      <Canvas
        shadows
        dpr={[1, 1.5]}
        camera={{ position: CAM_PRESETS.iso.pos, fov: 38 }}
        gl={{
          antialias: true,
          localClippingEnabled: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.08,
        }}
      >
        <color attach="background" args={["#0A0C0F"]} />
        <ambientLight intensity={0.2} />
        <directionalLight position={[4, 6, 4]} intensity={1.5} castShadow shadow-mapSize={[1024, 1024]} />
        <Suspense fallback={null}>
          <Environment files="/env/studio.hdr" />
          <CameraRig preset={camPreset} controlsRef={controlsRef} />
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
          />
          <ContactShadows position={[0, -1.56, 0]} opacity={0.7} scale={11} blur={2.1} far={3.8} />
          <OrbitControls
            ref={controlsRef}
            enableDamping
            dampingFactor={0.07}
            enablePan={false}
            autoRotate={!reducedMotion}
            autoRotateSpeed={0.35}
            minDistance={2.0}
            maxDistance={8.5}
          />
          <EffectComposer>
            <Bloom luminanceThreshold={1.0} mipmapBlur intensity={0.9} />
          </EffectComposer>
        </Suspense>
      </Canvas>

      {/* Bottom-left preset, data source, RPM & slowed-pulse telemetry corner */}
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

      {/* Top-right camera presets, cutaway + exploded view controls */}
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
          className={`border px-2.5 py-1 font-mono text-[11px] rounded-[2px] ${
            exploded ? "border-cool bg-cool/15 text-cool" : "border-hairline text-ink hover:border-cool"
          }`}
        >
          {exploded ? "Assemble" : "Explode"}
        </button>
      </div>
    </div>
  );
});
