"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { ContactShadows, Environment, Lightformer, OrbitControls, useGLTF } from "@react-three/drei";
import { memo, Suspense, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { formatFaultLocation } from "../lib/api";

type Geometry = {
  bore_mm: number;
  outer_diameter_mm: number;
  roller_count: number;
  roller_diameter_mm: number;
  pitch_diameter_mm: number;
  contact_angle_deg: number;
  rpm: number;
  reference: string;
};

const MODEL_PATH = "/models/motor_pump_bearing.glb";

const DEFAULT_SYNTHETIC_GEOMETRY: Geometry = {
  bore_mm: 25,
  outer_diameter_mm: 52,
  roller_count: 10,
  roller_diameter_mm: 7.5,
  pitch_diameter_mm: 37.5,
  contact_angle_deg: 0,
  rpm: 3600,
  reference: "SKF 6205-2RS · 3600 RPM (SYNTHETIC)",
};

const OPERATING_PRESETS = [
  { label: "SKF 6205-2RS · 3600 RPM (SYNTHETIC demo preset)", rpm: 3600, bore_mm: 25 },
  { label: "FEMTO condition 1 · 1800 RPM / 4000 N", rpm: 1800, bore_mm: 20 },
  { label: "FEMTO condition 2 · 1650 RPM / 4200 N", rpm: 1650, bore_mm: 20 },
  { label: "FEMTO condition 3 · 1500 RPM / 5000 N", rpm: 1500, bore_mm: 20 },
  { label: "IMS · Rexnord ZA-2115 · 2000 RPM / 6000 lb radial", rpm: 2000, bore_mm: 49.2125 },
];

type TwinProps = {
  health: number | null;
  cursor: number;
  playing?: boolean;
  speed?: number;
  rmsMultiple?: number;
  faultLocation?: string;
  presetName?: string;
  dataSource?: string;
  rpm?: number;
  compact?: boolean;
};

function MotorPumpAssembly({
  geometry,
  health,
  cursor,
  playing,
  speed,
  liveSpin,
  rmsMultiple,
  faultLocation,
  cutaway,
  exploded,
}: {
  geometry: Geometry;
  health: number | null;
  cursor: number;
  playing: boolean;
  speed: number;
  liveSpin: boolean;
  rmsMultiple: number;
  faultLocation: string;
  cutaway: number;
  exploded: boolean;
}) {
  const gltf = useGLTF(MODEL_PATH);
  const rootRef = useRef<THREE.Group>(null);
  const baseplateRef = useRef<THREE.Mesh>(null);
  const fanCowlRef = useRef<THREE.Mesh>(null);
  const motorRef = useRef<THREE.Mesh>(null);
  const couplingLeftRef = useRef<THREE.Mesh>(null);
  const couplingSpiderRef = useRef<THREE.Mesh>(null);
  const couplingRightRef = useRef<THREE.Mesh>(null);
  const sealLeftRef = useRef<THREE.Mesh>(null);
  const sealRightRef = useRef<THREE.Mesh>(null);
  const housingBackRef = useRef<THREE.Mesh>(null);
  const housingFrontRef = useRef<THREE.Mesh>(null);
  const housingBoltsRef = useRef<THREE.Mesh>(null);
  const outerRaceRef = useRef<THREE.Mesh>(null);
  const innerRaceRef = useRef<THREE.Mesh>(null);
  const shaftRef = useRef<THREE.Mesh>(null);
  const impellerRef = useRef<THREE.Mesh>(null);
  const pumpVoluteRef = useRef<THREE.Mesh>(null);
  const pumpCoverRef = useRef<THREE.Mesh>(null);
  const cageGroupRef = useRef<THREE.Group>(null);
  const rollerRefs = useRef<Array<THREE.Mesh | null>>([]);
  const guideAxisRef = useRef<THREE.Mesh>(null);
  const guideMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const pitRef = useRef<THREE.Mesh>(null);
  const pulseRingRef = useRef<THREE.Mesh>(null);
  const pulseMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const phaseRef = useRef(0);
  const smoothCursorRef = useRef(cursor);
  const explodeProgress = useRef(0);

  // Refs for physics props so useFrame never triggers React allocations
  const physicsRef = useRef({ health, cursor, playing, speed, liveSpin, rmsMultiple, faultLocation, cutaway, exploded });
  physicsRef.current = { health, cursor, playing, speed, liveSpin, rmsMultiple, faultLocation, cutaway, exploded };

  const nodes = gltf.nodes as Record<string, THREE.Mesh>;

  const hi = Math.max(0, health ?? 0);
  const activeFault = faultLocation === "bpfi" || faultLocation === "bsf" ? faultLocation : "bpfo";
  const hasVisibleWear = hi >= 0.06;

  const contactRad = (geometry.contact_angle_deg * Math.PI) / 180;
  const dRatio = Math.min(0.6, geometry.roller_diameter_mm / Math.max(geometry.pitch_diameter_mm, 1));
  const ftfRatio = 0.5 * (1 - dRatio * Math.cos(contactRad));
  const defectRateRatio =
    activeFault === "bpfi"
      ? 0.5 * geometry.roller_count * (1 + dRatio * Math.cos(contactRad))
      : activeFault === "bsf"
        ? (1 / Math.max(2 * dRatio, 0.2)) * (1 - (dRatio * Math.cos(contactRad)) ** 2)
        : geometry.roller_count * ftfRatio;

  const glowColor = useMemo(() => {
    if (hi >= 0.75) return new THREE.Color("#e84935");
    if (hi >= 0.4) return new THREE.Color("#e39f32");
    return new THREE.Color("#4fa89e");
  }, [hi]);

  const outerMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#d4dce0",
        metalness: 0.95,
        roughness: 0.13,
        emissive: activeFault === "bpfo" && hasVisibleWear ? glowColor : new THREE.Color("#000000"),
        emissiveIntensity: activeFault === "bpfo" && hasVisibleWear ? Math.min(1.15, hi * 0.78) : 0,
      }),
    [activeFault, glowColor, hasVisibleWear, hi],
  );

  const innerMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#dce3e6",
        metalness: 0.96,
        roughness: 0.12,
        emissive: activeFault === "bpfi" && hasVisibleWear ? glowColor : new THREE.Color("#000000"),
        emissiveIntensity: activeFault === "bpfi" && hasVisibleWear ? Math.min(1.15, hi * 0.78) : 0,
      }),
    [activeFault, glowColor, hasVisibleWear, hi],
  );

  const rollerMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#eef3f5",
        metalness: 0.97,
        roughness: 0.09,
        emissive: glowColor,
        emissiveIntensity: hasVisibleWear ? Math.min(0.85, 0.08 + hi * 0.5) : 0.04,
      }),
    [glowColor, hasVisibleWear, hi],
  );

  const housingFrontMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#38464d",
        metalness: 0.68,
        roughness: 0.4,
        transparent: cutaway > 0.02,
        opacity: Math.max(0.05, 1 - cutaway * 0.95),
        depthWrite: cutaway < 0.15,
      }),
    [cutaway],
  );

  const rollerIndices = useMemo(
    () => Array.from({ length: Math.max(3, Math.min(24, Math.round(geometry.roller_count))) }, (_, i) => i),
    [geometry.roller_count],
  );

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const p = physicsRef.current;
    const reducedMotion =
      typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Smooth cursor interpolation like video tape
    smoothCursorRef.current += (p.cursor - smoothCursorRef.current) * Math.min(1, dt * 16);

    if (!reducedMotion && (p.liveSpin || p.playing)) {
      const spinMult = p.playing ? Math.min(p.speed, 16) * 0.35 : 0.22;
      phaseRef.current += dt * (geometry.rpm / 60) * spinMult * Math.PI * 2 * 0.15;
    }

    const shaftAngle = smoothCursorRef.current * 0.75 + phaseRef.current;
    const cageAngle = shaftAngle * ftfRatio;

    // Smooth ease-out exploded view factor
    const targetExplode = p.exploded ? 1 : 0;
    explodeProgress.current += (targetExplode - explodeProgress.current) * Math.min(1, dt * 6.5);
    const ex = explodeProgress.current;

    // Multi-axis CAD explosion
    if (baseplateRef.current) baseplateRef.current.position.y = -0.22 * ex;
    if (fanCowlRef.current) fanCowlRef.current.position.x = -1.45 * ex;
    if (motorRef.current) motorRef.current.position.x = -0.95 * ex;
    if (couplingLeftRef.current) {
      couplingLeftRef.current.position.x = -0.64 * ex;
      couplingLeftRef.current.rotation.x = shaftAngle;
    }
    if (couplingSpiderRef.current) {
      couplingSpiderRef.current.position.x = -0.46 * ex;
      couplingSpiderRef.current.rotation.x = shaftAngle;
    }
    if (couplingRightRef.current) {
      couplingRightRef.current.position.x = -0.28 * ex;
      couplingRightRef.current.rotation.x = shaftAngle;
    }
    if (sealLeftRef.current) sealLeftRef.current.position.x = -0.24 * ex;
    if (sealRightRef.current) sealRightRef.current.position.x = 0.24 * ex;

    if (housingBackRef.current) {
      housingBackRef.current.position.set(0, -0.34 * ex, -0.18 * ex);
    }
    if (housingFrontRef.current) {
      housingFrontRef.current.position.set(0, 0.72 * ex + p.cutaway * 0.18, 0.28 * ex + p.cutaway * 0.35);
      housingFrontRef.current.visible = p.cutaway < 0.98 || ex > 0.15;
    }
    if (housingBoltsRef.current) {
      housingBoltsRef.current.position.set(0, 1.02 * ex + p.cutaway * 0.2, 0.28 * ex + p.cutaway * 0.35);
      housingBoltsRef.current.visible = p.cutaway < 0.98 || ex > 0.15;
    }

    if (outerRaceRef.current) outerRaceRef.current.position.x = -0.16 * ex;
    if (innerRaceRef.current) {
      innerRaceRef.current.position.x = 0.18 * ex;
      innerRaceRef.current.rotation.x = shaftAngle;
    }
    if (shaftRef.current) {
      shaftRef.current.rotation.x = shaftAngle;
    }
    if (cageGroupRef.current) {
      cageGroupRef.current.rotation.x = cageAngle;
    }
    // Radially fan rollers slightly in exploded view & spin each ball on its own axis
    const pitchR = 0.365 + 0.085 * ex;
    for (let i = 0; i < rollerIndices.length; i++) {
      const m = rollerRefs.current[i];
      if (!m) continue;
      const ang = (2 * Math.PI * i) / rollerIndices.length;
      m.position.set(0, pitchR * Math.cos(ang), pitchR * Math.sin(ang));
      m.rotation.x = shaftAngle * 2.2;
    }

    if (impellerRef.current) {
      impellerRef.current.position.x = 0.56 * ex;
      impellerRef.current.rotation.x = shaftAngle;
    }
    if (pumpVoluteRef.current) pumpVoluteRef.current.position.x = 0.92 * ex;
    if (pumpCoverRef.current) pumpCoverRef.current.position.x = 1.38 * ex;

    if (guideAxisRef.current && guideMatRef.current) {
      guideAxisRef.current.visible = ex > 0.03;
      guideMatRef.current.opacity = Math.min(0.45, ex * 0.55);
    }

    // RMS-scaled vibration shake
    if (rootRef.current) {
      const shakeAmp = Math.min(0.055, Math.max(0, p.rmsMultiple - 1) * 0.015);
      if (shakeAmp > 0 && !reducedMotion) {
        const t = smoothCursorRef.current * 1.6 + phaseRef.current * 4.5;
        rootRef.current.position.y = Math.sin(t * 7.3) * shakeAmp;
        rootRef.current.position.z = Math.cos(t * 5.9) * shakeAmp * 0.7;
      } else {
        rootRef.current.position.set(0, 0, 0);
      }
    }

    // Defect-pass shock pulse
    const curHi = Math.max(0, p.health ?? 0);
    const curWear = curHi >= 0.06;
    const passPhase = (Math.abs(shaftAngle * defectRateRatio) % (2 * Math.PI)) / (2 * Math.PI);
    const pulseIntensity = curWear ? Math.max(0, 1 - passPhase * 3.4) * Math.min(1.4, curHi) : 0;

    if (pulseRingRef.current && pulseMatRef.current) {
      pulseRingRef.current.scale.setScalar(0.45 + passPhase * 2.2);
      pulseRingRef.current.visible = curWear && pulseIntensity > 0.03;
      pulseMatRef.current.opacity = Math.min(0.85, pulseIntensity * 0.8);
    }

    if (pitRef.current && pulseRingRef.current) {
      if (activeFault === "bpfo") {
        pitRef.current.position.set(-0.16 * ex, -0.47, 0);
        pulseRingRef.current.position.set(-0.16 * ex, -0.46, 0);
      } else if (activeFault === "bpfi") {
        pitRef.current.position.set(0.18 * ex, 0.27 * Math.cos(shaftAngle), 0.27 * Math.sin(shaftAngle));
        pulseRingRef.current.position.set(0.18 * ex, 0.28 * Math.cos(shaftAngle), 0.28 * Math.sin(shaftAngle));
      } else {
        pitRef.current.position.set(0, pitchR * Math.cos(cageAngle), pitchR * Math.sin(cageAngle));
        pulseRingRef.current.position.set(0, pitchR * Math.cos(cageAngle), pitchR * Math.sin(cageAngle));
      }
    }
  });

  const pitScale = hasVisibleWear ? Math.min(1.85, 0.35 + hi * 1.1) : 0.001;

  return (
    <group ref={rootRef} position={[0.18, -0.05, 0]}>
      <mesh ref={baseplateRef} geometry={nodes.baseplate.geometry} material={nodes.baseplate.material} receiveShadow />
      <mesh ref={fanCowlRef} geometry={nodes.fan_cowl.geometry} material={nodes.fan_cowl.material} castShadow />
      <mesh ref={motorRef} geometry={nodes.motor_body.geometry} material={nodes.motor_body.material} castShadow receiveShadow />

      <mesh ref={couplingLeftRef} geometry={nodes.coupling_left.geometry} material={nodes.coupling_left.material} castShadow />
      <mesh ref={couplingSpiderRef} geometry={nodes.coupling_spider.geometry} material={nodes.coupling_spider.material} />
      <mesh ref={couplingRightRef} geometry={nodes.coupling_right.geometry} material={nodes.coupling_right.material} castShadow />

      <mesh ref={sealLeftRef} geometry={nodes.seal_left.geometry} material={nodes.seal_left.material} />
      <mesh ref={sealRightRef} geometry={nodes.seal_right.geometry} material={nodes.seal_right.material} />
      <mesh ref={housingBackRef} geometry={nodes.housing_back.geometry} material={nodes.housing_back.material} castShadow receiveShadow />
      <mesh ref={housingFrontRef} geometry={nodes.housing_front.geometry} material={housingFrontMat} />
      <mesh ref={housingBoltsRef} geometry={nodes.housing_bolts.geometry} material={nodes.housing_bolts.material} />

      <mesh ref={outerRaceRef} geometry={nodes.outer_race.geometry} material={outerMat} castShadow />
      <mesh ref={innerRaceRef} geometry={nodes.inner_race.geometry} material={innerMat} castShadow />
      <mesh ref={shaftRef} geometry={nodes.shaft.geometry} material={nodes.shaft.material} castShadow />

      <group ref={cageGroupRef}>
        <mesh geometry={nodes.cage.geometry} material={nodes.cage.material} />
        {rollerIndices.map((idx) => {
          const angle = (2 * Math.PI * idx) / rollerIndices.length;
          const rGeom = nodes[`roller_${idx % 10}`].geometry;
          const isFaultRoller = activeFault === "bsf" && idx === 0 && hasVisibleWear;
          return (
            <mesh
              key={idx}
              ref={(el) => {
                rollerRefs.current[idx] = el;
              }}
              geometry={rGeom}
              material={rollerMat}
              position={[0, 0.365 * Math.cos(angle), 0.365 * Math.sin(angle)]}
              scale={isFaultRoller ? 1.08 : 1.0}
              castShadow
            />
          );
        })}
      </group>

      <mesh ref={impellerRef} geometry={nodes.impeller.geometry} material={nodes.impeller.material} castShadow />
      <mesh ref={pumpVoluteRef} geometry={nodes.pump_volute.geometry} material={nodes.pump_volute.material} castShadow receiveShadow />
      <mesh ref={pumpCoverRef} geometry={nodes.pump_cover.geometry} material={nodes.pump_cover.material} castShadow />

      {/* Centerline alignment guide visible in exploded view */}
      <mesh ref={guideAxisRef} position={[0, 0, 0]} rotation={[0, 0, Math.PI / 2]} visible={false}>
        <cylinderGeometry args={[0.012, 0.012, 5.6, 8]} />
        <meshBasicMaterial ref={guideMatRef} color="#6cd4c9" transparent opacity={0.4} />
      </mesh>

      {/* Diagnosed wear pit scaled by Health Index */}
      <mesh ref={pitRef} visible={hasVisibleWear} scale={[pitScale, pitScale * 0.65, pitScale]}>
        <sphereGeometry args={[0.048, 16, 12]} />
        <meshStandardMaterial
          color="#2a0d0b"
          emissive={glowColor}
          emissiveIntensity={Math.min(1.3, 0.25 + hi * 0.9)}
          roughness={0.85}
          metalness={0.2}
        />
      </mesh>

      {/* Roller-defect pass shock pulse ring */}
      <mesh ref={pulseRingRef} rotation={[0, Math.PI / 2, 0]} visible={false}>
        <ringGeometry args={[0.055, 0.092, 28]} />
        <meshBasicMaterial ref={pulseMatRef} color="#ff5d47" transparent opacity={0.75} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

useGLTF.preload(MODEL_PATH);

export const BearingTwin = memo(function BearingTwin({
  health,
  cursor,
  playing = false,
  speed = 1,
  rmsMultiple = 1,
  faultLocation = "bpfo",
  presetName,
  dataSource = "SYNTHETIC",
  rpm,
  compact = false,
}: TwinProps) {
  const [geometry, setGeometry] = useState<Geometry>({
    ...DEFAULT_SYNTHETIC_GEOMETRY,
    rpm: rpm ?? DEFAULT_SYNTHETIC_GEOMETRY.rpm,
    reference: presetName ?? DEFAULT_SYNTHETIC_GEOMETRY.reference,
  });
  const [cutaway, setCutaway] = useState(0.75);
  const [exploded, setExploded] = useState(false);
  const [liveSpin, setLiveSpin] = useState(true);
  const controlsRef = useRef<OrbitControlsImpl>(null);

  const ftfHz =
    (geometry.rpm / 60) *
    0.5 *
    (1 - (geometry.roller_diameter_mm / geometry.pitch_diameter_mm) * Math.cos((geometry.contact_angle_deg * Math.PI) / 180));
  const ftfRpm = ftfHz * 60;
  const faultText = formatFaultLocation(faultLocation, dataSource === "SYNTHETIC");
  const update = <K extends keyof Geometry>(key: K, value: Geometry[K]) =>
    setGeometry(previous => ({ ...previous, [key]: value }));

  return (
    <section className={`panel twin twin-3d${compact ? " twin-compact" : ""}`} aria-label="Interactive 3D motor-pump and cutaway bearing digital twin">
      <div className="twin-hud-top">
        <span className="twin-label">
          3D Digital Twin · {geometry.reference} · <span className="twin-source-pill">{dataSource}</span>
        </span>
        <div className="twin-quick-controls">
          <label className="cutaway-control">
            Cutaway {Math.round(cutaway * 100)}%
            <input
              aria-label="Bearing housing cutaway slider"
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={cutaway}
              onChange={e => setCutaway(Number(e.target.value))}
            />
          </label>
          <button
            type="button"
            className={exploded ? "selected" : ""}
            aria-pressed={exploded}
            onClick={() => setExploded(v => !v)}
          >
            {exploded ? "Assemble" : "Exploded view"}
          </button>
          <button
            type="button"
            className={liveSpin ? "selected" : ""}
            aria-pressed={liveSpin}
            onClick={() => setLiveSpin(v => !v)}
          >
            {liveSpin ? "Spin: ON" : "Spin: OFF"}
          </button>
          <button
            type="button"
            onClick={() => controlsRef.current?.reset()}
            title="Reset camera angle"
          >
            Reset view
          </button>
        </div>
      </div>

      <Canvas shadows camera={{ position: [1.65, 1.35, 3.85], fov: 37 }} dpr={[1, 2]}>
        <color attach="background" args={["#1c272d"]} />
        <ambientLight intensity={0.35} />
        <directionalLight position={[4, 5, 4]} intensity={1.8} castShadow shadow-mapSize={[1024, 1024]} />
        <Environment resolution={256}>
          <Lightformer form="rect" intensity={2.3} color="#ebf3f5" position={[0, 4, 2]} rotation={[Math.PI / 2, 0, 0]} scale={[8, 4, 1]} />
          <Lightformer form="rect" intensity={1.6} color="#ffebd4" position={[5, 2, 3]} rotation={[0, -Math.PI / 2, 0]} scale={[4, 4, 1]} />
          <Lightformer form="rect" intensity={1.3} color="#9ad4dc" position={[-5, 1.5, -3]} rotation={[0, Math.PI / 2, 0]} scale={[5, 3, 1]} />
        </Environment>
        <Suspense fallback={null}>
          <MotorPumpAssembly
            geometry={geometry}
            health={health}
            cursor={cursor}
            playing={playing}
            speed={speed}
            liveSpin={liveSpin}
            rmsMultiple={rmsMultiple}
            faultLocation={faultLocation}
            cutaway={cutaway}
            exploded={exploded}
          />
          <ContactShadows position={[0, -1.08, 0]} opacity={0.58} scale={10} blur={2.1} far={3.5} />
          <OrbitControls
            ref={controlsRef}
            enableDamping
            dampingFactor={0.08}
            enablePan={false}
            minDistance={2.1}
            maxDistance={9.5}
          />
        </Suspense>
      </Canvas>

      <div className="twin-data">
        <span>
          Hour {cursor} · Shaft {geometry.rpm} RPM · Cage FTF {ftfHz.toFixed(1)} Hz ({ftfRpm.toFixed(0)} RPM) · Zone: {faultText} · RMS {rmsMultiple.toFixed(2)}× · HI {(health ?? 0).toFixed(2)}
        </span>
      </div>

      <details className="twin-controls">
        <summary>Preset &amp; geometry</summary>
        <label>
          Operating preset
          <select
            aria-label="Dataset operating preset"
            defaultValue="0"
            onChange={event => {
              const cond = OPERATING_PRESETS[Number(event.target.value)];
              if (cond) {
                setGeometry(previous => ({
                  ...previous,
                  rpm: cond.rpm,
                  bore_mm: cond.bore_mm,
                  reference: cond.label,
                }));
              }
            }}
          >
            {OPERATING_PRESETS.map((cond, index) => (
              <option key={cond.label} value={index}>
                {cond.label}
              </option>
            ))}
          </select>
        </label>
        <div>
          {(["rpm", "bore_mm", "outer_diameter_mm", "pitch_diameter_mm", "roller_diameter_mm", "roller_count", "contact_angle_deg"] as const).map(key => (
            <label key={key}>
              {key.replaceAll("_", " ")}
              <input
                type="number"
                min={key === "roller_count" ? 3 : 1}
                max={key === "roller_count" ? 24 : 5000}
                value={geometry[key]}
                onChange={event => update(key, Number(event.target.value))}
              />
            </label>
          ))}
        </div>
      </details>
    </section>
  );
});
