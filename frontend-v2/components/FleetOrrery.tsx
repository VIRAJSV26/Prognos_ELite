"use client";

import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import * as THREE from "three";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Html } from "@react-three/drei";
import { Bloom, EffectComposer, Vignette } from "@react-three/postprocessing";
import {
  DISPLAY_SLOW_FACTOR,
  formatInr,
  getJson,
  statusColor,
  thermalColor,
  waitingCostAtRisk,
  type Machine,
} from "@/lib/api";
import { LightweightBearingCore } from "./BearingTwin3D";
import { ExplainDrawer } from "./ExplainDrawer";
import { TriageBoard } from "./TriageBoard";

const LAST_CURSOR = 69;

interface SlotPose {
  pos: [number, number, number];
  scale: number;
}

const URGENCY_SLOTS: SlotPose[] = [
  { pos: [0, -0.08, 2.45], scale: 1.35 },
  { pos: [2.85, 0.22, 1.15], scale: 0.96 },
  { pos: [-2.85, 0.22, 1.15], scale: 0.94 },
  { pos: [3.15, 0.56, -1.35], scale: 0.76 },
  { pos: [-3.15, 0.56, -1.35], scale: 0.74 },
  { pos: [0, 0.78, -2.75], scale: 0.62 },
];

function checkWebGLAvailable(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const canvas = document.createElement("canvas");
    return !!(
      window.WebGLRenderingContext &&
      (canvas.getContext("webgl2") || canvas.getContext("webgl") || canvas.getContext("experimental-webgl"))
    );
  } catch {
    return false;
  }
}

class CanvasErrorBoundary extends Component<
  { onError: () => void; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

function AmbientDust({ reducedMotion }: { reducedMotion: boolean }) {
  const ptsRef = useRef<THREE.Points>(null);

  const { geom, count } = useMemo(() => {
    const n = 220;
    const positions = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const r = 2.5 + Math.random() * 8.5;
      const theta = Math.random() * Math.PI * 2;
      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = -2.2 + Math.random() * 5.2;
      positions[i * 3 + 2] = Math.sin(theta) * r - 1.0;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return { geom: g, count: n };
  }, []);

  useEffect(() => () => geom.dispose(), [geom]);

  useFrame((_, delta) => {
    if (!ptsRef.current || reducedMotion) return;
    ptsRef.current.rotation.y += delta * 0.014;
    const pos = geom.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < count; i++) {
      let y = pos.getY(i) + delta * 0.035;
      if (y > 3.0) y = -2.2;
      pos.setY(i, y);
    }
    pos.needsUpdate = true;
  });

  return (
    <points ref={ptsRef} geometry={geom}>
      <pointsMaterial
        color="#8793A1"
        size={0.028}
        transparent
        opacity={0.38}
        sizeAttenuation
        depthWrite={false}
      />
    </points>
  );
}

function HeatShimmer({ color, active }: { color: string; active: boolean }) {
  const ptsRef = useRef<THREE.Points>(null);
  const geom = useMemo(() => {
    const n = 18;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 0.4 + Math.random() * 0.7;
      arr[i * 3] = Math.cos(a) * r;
      arr[i * 3 + 1] = -0.3 + Math.random() * 1.4;
      arr[i * 3 + 2] = Math.sin(a) * r;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    return g;
  }, []);

  useEffect(() => () => geom.dispose(), [geom]);

  useFrame((_, delta) => {
    if (!ptsRef.current || !active) return;
    const attr = geom.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < attr.count; i++) {
      let y = attr.getY(i) + delta * 0.55;
      if (y > 1.3) y = -0.3;
      attr.setY(i, y);
    }
    attr.needsUpdate = true;
  });

  if (!active) return null;

  return (
    <points ref={ptsRef} geometry={geom}>
      <pointsMaterial
        color={color}
        size={0.05}
        transparent
        opacity={0.72}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </points>
  );
}

function FpsMonitor({ onLowFps }: { onLowFps: () => void }) {
  const lowSeconds = useRef(0);
  const triggered = useRef(false);

  useFrame((_, delta) => {
    if (triggered.current) return;
    const dt = Math.min(0.25, Math.max(0.001, delta));
    const fps = 1 / dt;
    if (fps < 30) {
      lowSeconds.current += dt;
      if (lowSeconds.current >= 3.0) {
        triggered.current = true;
        onLowFps();
      }
    } else {
      lowSeconds.current = Math.max(0, lowSeconds.current - dt * 0.5);
    }
  });

  return null;
}

function OrreryBearingNode({
  machine,
  rank,
  asof,
  isFocused,
  isHovered,
  divingId,
  reducedMotion,
  onHover,
  onSelect,
}: {
  machine: Machine;
  rank: number;
  asof: number;
  isFocused: boolean;
  isHovered: boolean;
  divingId: string | null;
  reducedMotion: boolean;
  onHover: (id: string | null) => void;
  onSelect: (id: string, worldPos: THREE.Vector3) => void;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const haloRef = useRef<THREE.Mesh>(null);
  const matHaloRef = useRef<THREE.MeshBasicMaterial>(null);

  const slot = URGENCY_SLOTS[Math.min(rank, URGENCY_SLOTS.length - 1)];
  const st = machine.state;
  const hi = st.health_index;
  const isCritical = st.status === "Critical";
  const color = statusColor(st.status);
  const thermal = thermalColor(hi);
  const pinVisible = rank === 0 || isHovered || isFocused;
  const isOtherDiving = divingId !== null && divingId !== machine.id;

  const targetScale = useRef(slot.scale);
  targetScale.current = isOtherDiving
    ? 0.08
    : slot.scale * (isHovered && divingId === null ? 1.07 : 1);

  const targetPos = useRef(new THREE.Vector3(...slot.pos));
  targetPos.current.set(
    slot.pos[0],
    slot.pos[1] + (isHovered && divingId === null ? 0.26 : 0),
    slot.pos[2],
  );

  useFrame((state, delta) => {
    if (!groupRef.current) return;
    const dampSpeed = reducedMotion ? 16 : 4.2; // ~0.8s smooth settle across urgency changes
    groupRef.current.position.x = THREE.MathUtils.damp(
      groupRef.current.position.x,
      targetPos.current.x,
      dampSpeed,
      delta,
    );
    groupRef.current.position.y = THREE.MathUtils.damp(
      groupRef.current.position.y,
      targetPos.current.y,
      dampSpeed,
      delta,
    );
    groupRef.current.position.z = THREE.MathUtils.damp(
      groupRef.current.position.z,
      targetPos.current.z,
      dampSpeed,
      delta,
    );

    const nextS = THREE.MathUtils.damp(
      groupRef.current.scale.x,
      targetScale.current,
      dampSpeed,
      delta,
    );
    groupRef.current.scale.setScalar(nextS);

    // Subtle presentation tilt toward viewer
    groupRef.current.rotation.x = THREE.MathUtils.damp(
      groupRef.current.rotation.x,
      0.24,
      6,
      delta,
    );
    groupRef.current.rotation.y = THREE.MathUtils.damp(
      groupRef.current.rotation.y,
      -slot.pos[0] * 0.08,
      6,
      delta,
    );

    if (haloRef.current && matHaloRef.current && isCritical) {
      const pulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(state.clock.elapsedTime * 3.8);
      haloRef.current.scale.setScalar(1.38 + pulse * 0.14);
      matHaloRef.current.opacity = 0.22 + pulse * 0.38;
    }
  });

  const handleClick = (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    const wp = new THREE.Vector3(...slot.pos);
    if (groupRef.current) {
      groupRef.current.getWorldPosition(wp);
    }
    onSelect(machine.id, wp);
  };

  const serviceText =
    st.recommended_service_at_hours != null
      ? `Service ≤ h${st.recommended_service_at_hours.toFixed(1)}`
      : st.health_index !== null
        ? "Service window: Nominal"
        : "Baseline window";

  const rpmLabel =
    st.rpm != null && Number.isFinite(st.rpm)
      ? `${Math.round(st.rpm).toLocaleString("en-IN")} RPM · slowed ×${DISPLAY_SLOW_FACTOR}`
      : "RPM not recorded";

  return (
    <group
      ref={groupRef}
      position={slot.pos}
      scale={slot.scale}
      onPointerOver={e => {
        e.stopPropagation();
        document.body.style.cursor = "pointer";
        onHover(machine.id);
      }}
      onPointerOut={() => {
        document.body.style.cursor = "auto";
        onHover(null);
      }}
      onClick={handleClick}
    >
      {/* Subtle hit sphere so small/back bearings click effortlessly */}
      <mesh visible={false}>
        <sphereGeometry args={[1.45, 10, 10]} />
        <meshBasicMaterial transparent opacity={0} />
      </mesh>

      <LightweightBearingCore
        health={hi}
        rpm={st.rpm ?? undefined}
        faultLocation={st.localisation?.location}
        cursor={asof}
        criticalGlow={isCritical}
      />

      {isCritical && (
        <mesh ref={haloRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.58, 0]}>
          <ringGeometry args={[1.18, 1.32, 48]} />
          <meshBasicMaterial
            ref={matHaloRef}
            color="#FF5A36"
            transparent
            opacity={0.45}
            side={THREE.DoubleSide}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
      )}

      <HeatShimmer color="#FF5A36" active={isCritical && !reducedMotion} />

      {divingId === null && (
        <Html
          position={[0, 1.48, 0]}
          center
          style={{
            pointerEvents: "none",
            transition: "opacity 180ms ease-out",
            opacity: pinVisible ? 1 : 0,
          }}
        >
          <div className="flex flex-col items-center">
            <div className="min-w-[184px] whitespace-nowrap border border-hairline bg-[#0A0C0F]/92 px-2.5 py-2 text-left rounded-[2px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink">{machine.name}</span>
                <span
                  className="font-mono text-[10px] font-semibold uppercase tracking-wider"
                  style={{ color }}
                >
                  {st.status}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[10px] text-muted">
                <span>{rpmLabel}</span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 border-t border-hairline/70 pt-1 font-mono text-[10px]">
                <span className="text-ink">{serviceText}</span>
                <span
                  className="font-semibold"
                  style={{ color: (hi ?? 0) > 1 ? "#FF5A36" : thermal }}
                >
                  {hi != null
                    ? (hi > 1 ? `HI ${hi.toFixed(2)} past failure level` : `HI ${hi.toFixed(2)}`)
                    : "HI —"}
                </span>
              </div>
            </div>
            <div
              className="h-5 w-px"
              style={{ backgroundColor: color, opacity: 0.75 }}
            />
          </div>
        </Html>
      )}
    </group>
  );
}

function OrreryScene({
  ranked,
  asof,
  focusedId,
  hoveredId,
  ringDragYaw,
  zoomOffsetRef,
  divingTarget,
  reducedMotion,
  onHover,
  onSelect,
  onLowFps,
}: {
  ranked: Machine[];
  asof: number;
  focusedId: string | null;
  hoveredId: string | null;
  ringDragYaw: number;
  zoomOffsetRef: React.MutableRefObject<number>;
  divingTarget: { id: string; worldPos: THREE.Vector3 } | null;
  reducedMotion: boolean;
  onHover: (id: string | null) => void;
  onSelect: (id: string, worldPos: THREE.Vector3) => void;
  onLowFps: () => void;
}) {
  const { camera } = useThree();
  const ringRef = useRef<THREE.Group>(null);
  const idleOrbitRef = useRef(0);
  const lookAtVec = useRef(new THREE.Vector3(0, 0.2, 0));

  useFrame((_, delta) => {
    // Pause ring orbit while hovered, diving, or reduced-motion
    if (!hoveredId && !divingTarget && !reducedMotion) {
      idleOrbitRef.current += delta * 0.18;
    }

    if (ringRef.current) {
      const sway = reducedMotion ? 0 : Math.sin(idleOrbitRef.current) * 0.16;
      const targetYaw = ringDragYaw + sway;
      ringRef.current.rotation.y = THREE.MathUtils.damp(
        ringRef.current.rotation.y,
        targetYaw,
        5,
        delta,
      );
    }

    if (divingTarget) {
      const targetCam = new THREE.Vector3(
        divingTarget.worldPos.x,
        divingTarget.worldPos.y + 0.58,
        divingTarget.worldPos.z + 2.25,
      );
      camera.position.lerp(targetCam, 1 - Math.exp(-3.4 * delta));
      lookAtVec.current.lerp(divingTarget.worldPos, 1 - Math.exp(-4.5 * delta));
      camera.lookAt(lookAtVec.current);
    } else {
      const zOff = zoomOffsetRef.current;
      const defaultCam = new THREE.Vector3(0, 2.35 + zOff * 0.32, 7.2 + zOff);
      const defaultLook = new THREE.Vector3(0, 0.15, 0.1);
      camera.position.lerp(defaultCam, 1 - Math.exp(-6 * delta));
      lookAtVec.current.lerp(defaultLook, 1 - Math.exp(-6 * delta));
      camera.lookAt(lookAtVec.current);
    }
  });

  return (
    <>
      <color attach="background" args={["#0A0C0F"]} />
      <fog attach="fog" args={["#0A0C0F", 8.5, 19]} />

      <Environment files="/env/studio.hdr" environmentIntensity={0.85} />
      <directionalLight position={[5, 7, 5]} intensity={1.7} color="#E8ECF1" />
      <directionalLight position={[-6, 3, -4]} intensity={0.85} color="#2DD4BF" />
      <pointLight position={[0, -2.5, 2]} intensity={0.45} color="#F5B83D" />

      <AmbientDust reducedMotion={reducedMotion} />

      <group ref={ringRef}>
        {/* Faint elliptical orbital floor guide ring */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.62, -0.15]} scale={[1.18, 0.92, 1]}>
          <ringGeometry args={[2.85, 2.88, 96]} />
          <meshBasicMaterial color="#222A33" transparent opacity={0.6} side={THREE.DoubleSide} />
        </mesh>

        {ranked.map((m, idx) => (
          <OrreryBearingNode
            key={m.id}
            machine={m}
            rank={idx}
            asof={asof}
            isFocused={focusedId === m.id}
            isHovered={hoveredId === m.id}
            divingId={divingTarget?.id ?? null}
            reducedMotion={reducedMotion}
            onHover={onHover}
            onSelect={onSelect}
          />
        ))}
      </group>

      <FpsMonitor onLowFps={onLowFps} />

      <EffectComposer multisampling={0}>
        <Bloom intensity={0.42} luminanceThreshold={0.95} luminanceSmoothing={0.25} mipmapBlur />
        <Vignette eskil={false} offset={0.24} darkness={0.74} />
      </EffectComposer>
    </>
  );
}

export function FleetOrrery({ initialMachines }: { initialMachines: Machine[] }) {
  const router = useRouter();
  const [frames, setFrames] = useState<Record<string, Machine[]> | null>(null);
  const [asof, setAsof] = useState<number>(initialMachines[0]?.fleet_asof ?? 48);
  const [playing, setPlaying] = useState(false);
  const [webglSupported, setWebglSupported] = useState(true);
  const [lowFpsFallback, setLowFpsFallback] = useState(false);
  const [listView, setListView] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [focusedIdx, setFocusedIdx] = useState<number | null>(null);
  const [ringDragYaw, setRingDragYaw] = useState(0);
  const [divingTarget, setDivingTarget] = useState<{ id: string; worldPos: THREE.Vector3 } | null>(null);
  const zoomOffsetRef = useRef(0);

  const dragRef = useRef<{ active: boolean; startX: number; baseYaw: number; moved: boolean }>({
    active: false,
    startX: 0,
    baseYaw: 0,
    moved: false,
  });

  useEffect(() => {
    setWebglSupported(checkWebGLAvailable());
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const isReduced = mq.matches;
    setReducedMotion(isReduced);
    if (!isReduced) {
      // Auto-play on first load at ~1h per 250ms, stopping cleanly at h69
      setPlaying(true);
    }
    const onMq = () => setReducedMotion(mq.matches);
    mq.addEventListener("change", onMq);
    return () => mq.removeEventListener("change", onMq);
  }, []);

  useEffect(() => {
    let active = true;
    getJson<Record<string, Machine[]>>("/api/fleet_timeline")
      .then(data => {
        if (active) setFrames(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!playing || divingTarget) return;
    const timer = window.setInterval(() => {
      setAsof(prev => {
        if (prev >= LAST_CURSOR) {
          setPlaying(false);
          return LAST_CURSOR;
        }
        return prev + 1;
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, [playing, divingTarget]);

  const machines = frames?.[String(asof)] ?? initialMachines;

  const { ranked, actCount, watchCount, healthyCount, urgentWithin6h, actNowWaitRisk } = useMemo(() => {
    const rankOrder: Record<string, number> = { Critical: 0, Alert: 1, Watch: 2, Healthy: 3 };
    const sorted = [...machines].sort((a, b) => {
      const d = (rankOrder[a.state.status] ?? 9) - (rankOrder[b.state.status] ?? 9);
      if (d !== 0) return d;
      return (a.state.rul_lower_hours ?? Infinity) - (b.state.rul_lower_hours ?? Infinity);
    });
    const act = sorted.filter(m => m.state.status === "Critical" || m.state.status === "Alert");
    const w = sorted.filter(m => m.state.status === "Watch");
    const h = sorted.filter(m => m.state.status === "Healthy");
    const within6 = act.filter(m => (m.state.service_in_hours ?? Infinity) <= 6).length;
    const risk6h = act.reduce((sum, m) => sum + waitingCostAtRisk(m.state), 0);
    return {
      ranked: sorted,
      actCount: act.length,
      watchCount: w.length,
      healthyCount: h.length,
      urgentWithin6h: within6,
      actNowWaitRisk: risk6h,
    };
  }, [machines]);

  const triggerDive = (id: string, worldPos?: THREE.Vector3) => {
    if (divingTarget) return;
    setPlaying(false);
    const rank = Math.max(0, ranked.findIndex(m => m.id === id));
    const fallbackPose = URGENCY_SLOTS[Math.min(rank, URGENCY_SLOTS.length - 1)].pos;
    setDivingTarget({ id, worldPos: worldPos ?? new THREE.Vector3(...fallbackPose) });
    window.setTimeout(() => {
      router.push(`/machines/${id}?asof=${asof}&dive=1`);
    }, reducedMotion ? 150 : 1150);
  };

  // Keyboard navigation: Left/Right focuses a bearing, Enter opens it
  useEffect(() => {
    if (listView || !webglSupported || lowFpsFallback) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        setFocusedIdx(prev => (prev === null ? 0 : (prev + 1) % ranked.length));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setFocusedIdx(prev => (prev === null ? ranked.length - 1 : (prev - 1 + ranked.length) % ranked.length));
      } else if (e.key === "Enter") {
        const target = ranked[focusedIdx ?? 0];
        if (target) triggerDive(target.id);
      } else if (e.key === " ") {
        e.preventDefault();
        if (!playing && asof >= LAST_CURSOR) setAsof(0);
        setPlaying(p => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Safety fallback: auto-render TriageBoard when WebGL unsupported, FPS < 30 for 3 s, or List View toggled
  if (!webglSupported || lowFpsFallback || listView) {
    return (
      <div>
        {listView && webglSupported && !lowFpsFallback && (
          <div className="border-b border-hairline bg-surface px-4 py-1.5 text-right md:px-6">
            <button
              type="button"
              onClick={() => setListView(false)}
              className="border border-hairline bg-bg px-2.5 py-1 font-mono text-xs text-cool hover:border-cool rounded-[2px]"
            >
              3D Orrery view
            </button>
          </div>
        )}
        <TriageBoard initialMachines={initialMachines} />
      </div>
    );
  }

  const focusedId = focusedIdx !== null ? (ranked[focusedIdx]?.id ?? null) : null;
  const headline =
    asof < 20
      ? `Collecting healthy baseline across ${machines.length} pumps`
      : `${urgentWithin6h} of ${machines.length} pumps need action within 6 h`;

  return (
    <main
      className="relative h-[calc(100vh-48px)] w-full overflow-hidden bg-bg select-none"
      onPointerDown={e => {
        dragRef.current = { active: true, startX: e.clientX, baseYaw: ringDragYaw, moved: false };
      }}
      onPointerMove={e => {
        if (!dragRef.current.active || divingTarget) return;
        const dx = e.clientX - dragRef.current.startX;
        if (Math.abs(dx) > 5) dragRef.current.moved = true;
        setRingDragYaw(dragRef.current.baseYaw + dx * 0.0055);
      }}
      onPointerUp={() => {
        dragRef.current.active = false;
      }}
      onPointerLeave={() => {
        dragRef.current.active = false;
      }}
      onWheel={e => {
        if (divingTarget) return;
        zoomOffsetRef.current = Math.max(-2.2, Math.min(9.0, zoomOffsetRef.current + e.deltaY * 0.005));
      }}
    >
      {/* Full-viewport 3D Fleet Orrery canvas */}
      <div className="absolute inset-0">
        <CanvasErrorBoundary onError={() => setWebglSupported(false)}>
          <Canvas
            camera={{ position: [0, 2.35, 7.2], fov: 40, near: 0.1, far: 45 }}
            dpr={[1, 1.5]}
            gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, powerPreference: "high-performance" }}
          >
            <OrreryScene
              ranked={ranked}
              asof={asof}
              focusedId={focusedId}
              hoveredId={hoveredId}
              ringDragYaw={ringDragYaw}
              zoomOffsetRef={zoomOffsetRef}
              divingTarget={divingTarget}
              reducedMotion={reducedMotion}
              onHover={setHoveredId}
              onSelect={(id, wp) => {
                if (!dragRef.current.moved) triggerDive(id, wp);
              }}
              onLowFps={() => setLowFpsFallback(true)}
            />
          </Canvas>
        </CanvasErrorBoundary>
      </div>

      {/* Smooth dark cross-fade veil at end of camera dive */}
      <div
        className={`pointer-events-none absolute inset-0 bg-[#0A0C0F] transition-opacity duration-500 ${
          divingTarget ? "opacity-80" : "opacity-0"
        }`}
      />

      {/* Top-left Mission Control HUD */}
      <header
        className={`pointer-events-none absolute left-4 top-4 right-4 z-20 flex flex-wrap items-start justify-between gap-4 md:left-6 md:right-6 transition-opacity duration-500 ${
          divingTarget ? "opacity-0" : "opacity-100"
        }`}
      >
        <div className="pointer-events-auto max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-muted">
            <span>Fleet Orrery</span>
            <span className="border border-hairline bg-surface/90 px-1.5 py-0.5 text-[10px] text-cool rounded-[2px]">
              Synthetic simulator fixture
            </span>
            <a href="/benchmark" className="text-cool underline underline-offset-4">
              Real FEMTO and IMS results
            </a>
            <button
              type="button"
              onClick={() => setListView(true)}
              className="border border-hairline bg-surface/90 px-2 py-0.5 text-[11px] text-ink hover:border-cool rounded-[2px]"
            >
              List view
            </button>
            <ExplainDrawer mode="triage" />
          </div>

          <h1
            className="mt-2 text-[34px] md:text-[46px] font-semibold leading-[1.06] tracking-tight text-ink"
            style={{ textWrap: "balance" }}
          >
            {headline}
          </h1>

          <p className="mt-2 font-mono text-xs text-muted">
            <span className="text-[#FF5A36]">Act now {actCount}</span> ·{" "}
            <span className="text-[#F5B83D]">Watch {watchCount}</span> ·{" "}
            <span className="text-[#2DD4BF]">Healthy {healthyCount}</span> ·{" "}
            Cost at risk if act-now machines wait 6 h:{" "}
            <span className="font-semibold text-ink">{formatInr(actNowWaitRisk)}</span>{" "}
            <span>(illustrative costs)</span>
          </p>
        </div>

        <div className="pointer-events-auto hidden md:flex flex-col items-end gap-1 border border-hairline bg-surface/85 px-3 py-2 font-mono text-[11px] text-muted rounded-[2px]">
          <span>Click bearing or press Enter to dive into cockpit</span>
          <span>Drag to rotate ring · ← / → cycle focus</span>
        </div>
      </header>

      {/* Bottom Slim Replay Bar */}
      <footer
        className={`pointer-events-auto absolute bottom-3 left-4 right-4 z-20 border border-hairline bg-surface/92 px-3 py-2.5 md:left-6 md:right-6 rounded-[2px] transition-opacity duration-500 ${
          divingTarget ? "opacity-0" : "opacity-100"
        }`}
      >
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => {
              if (!playing && asof >= LAST_CURSOR) setAsof(0);
              setPlaying(p => !p);
            }}
            className="border border-hairline bg-bg px-3 py-1 font-mono text-xs font-medium text-ink hover:border-cool rounded-[2px]"
          >
            {playing ? "Pause" : asof >= LAST_CURSOR ? "Replay" : "Play"}
          </button>

          <div className="flex flex-1 min-w-[200px] flex-col">
            <input
              type="range"
              min={0}
              max={LAST_CURSOR}
              step={1}
              value={asof}
              aria-label="Fleet replay clock"
              onChange={e => {
                setPlaying(false);
                setAsof(Number(e.target.value));
              }}
              className="w-full accent-[#2DD4BF]"
            />
            <div className="flex justify-between font-mono text-[10px] text-muted">
              <span>h0</span>
              <span>h20</span>
              <span>h40</span>
              <span>h60</span>
              <span>h69</span>
            </div>
          </div>

          <span className="font-mono text-xs text-ink">
            NOW h{asof} <span className="text-muted">· 70 snapshots, h0 to h69</span>
          </span>
        </div>
      </footer>
    </main>
  );
}
