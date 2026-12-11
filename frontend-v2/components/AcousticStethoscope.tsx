"use client";

import { useEffect, useRef, useState } from "react";
import { formatRaceLabel, thermalColor } from "@/lib/api";

const SLOW_FACTOR = 20;

export function AcousticStethoscope({
  health,
  rmsMultiple,
  faultLocation,
  rpm = 3600,
}: {
  health: number | null;
  rmsMultiple: number;
  faultLocation?: string;
  rpm?: number;
}) {
  const [active, setActive] = useState(false);
  const [mode, setMode] = useState<"full" | "isolate">("full");
  const [volume, setVolume] = useState(0.45);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const audioRef = useRef<{
    ctx: AudioContext;
    master: GainNode;
    noiseGain: GainNode;
    humGain: GainNode;
    analyser: AnalyserNode;
    timer: number;
  } | null>(null);

  const stateRef = useRef({ health, rmsMultiple, faultLocation, rpm, mode, volume });
  stateRef.current = { health, rmsMultiple, faultLocation, rpm, mode, volume };

  useEffect(() => {
    if (!active) {
      if (audioRef.current) {
        window.clearInterval(audioRef.current.timer);
        audioRef.current.ctx.close().catch(() => {});
        audioRef.current = null;
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const master = ctx.createGain();
    master.gain.value = stateRef.current.volume;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    master.connect(analyser);
    analyser.connect(ctx.destination);

    // 1. Broadband mechanical noise floor (scaled by RMS)
    const bufferSize = ctx.sampleRate * 2;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuffer;
    noiseSrc.loop = true;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = "bandpass";
    noiseFilter.frequency.value = 650;
    noiseFilter.Q.value = 0.8;

    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.04;
    noiseSrc.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(master);
    noiseSrc.start();

    // 2. Shaft rotational hum (fundamental slowed for audible clarity)
    const humOsc = ctx.createOscillator();
    humOsc.type = "triangle";
    humOsc.frequency.value = 55;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.05;
    humOsc.connect(humGain);
    humGain.connect(master);
    humOsc.start();

    // 3. Defect impact impulse scheduler (metallic bearing resonance at 2400 Hz)
    let nextImpactTime = ctx.currentTime + 0.02;
    let phase = 0;
    const timer = window.setInterval(() => {
      const s = stateRef.current;
      const hi = Math.max(0, s.health ?? 0);
      const isIsolate = s.mode === "isolate";

      master.gain.setTargetAtTime(s.volume, ctx.currentTime, 0.03);
      humGain.gain.setTargetAtTime(isIsolate ? 0.0 : 0.055, ctx.currentTime, 0.04);
      noiseGain.gain.setTargetAtTime(
        isIsolate ? 0.008 : Math.min(0.22, 0.025 + Math.max(0, s.rmsMultiple - 1) * 0.04),
        ctx.currentTime,
        0.04,
      );

      const loc = s.faultLocation;
      const hasFault = (loc === "bpfo" || loc === "bpfi" || loc === "bsf") && hi >= 0.06;
      if (!hasFault) {
        nextImpactTime = ctx.currentTime + 0.05;
        return;
      }

      const baseHz = loc === "bpfi" ? 360 : loc === "bsf" ? 144 : 240;
      const audibleHz = (baseHz * (s.rpm / 3600)) / SLOW_FACTOR; // 7.2 - 18 Hz rhythmic clicks
      const period = 1 / Math.max(2, audibleHz);

      while (nextImpactTime < ctx.currentTime + 0.12) {
        phase += 0.35;
        const mod = loc === "bpfi" ? 0.55 + 0.45 * Math.sin(phase) : 1.0;
        const amp = Math.min(0.75, (0.12 + hi * 0.45) * mod);

        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(loc === "bpfi" ? 2650 : loc === "bsf" ? 1950 : 2300, nextImpactTime);
        osc.frequency.exponentialRampToValueAtTime(750, nextImpactTime + 0.035);

        env.gain.setValueAtTime(0.0001, nextImpactTime);
        env.gain.linearRampToValueAtTime(amp, nextImpactTime + 0.002);
        env.gain.exponentialRampToValueAtTime(0.0001, nextImpactTime + 0.045);

        osc.connect(env);
        env.connect(master);
        osc.start(nextImpactTime);
        osc.stop(nextImpactTime + 0.05);

        nextImpactTime += period;
      }
    }, 35);

    audioRef.current = { ctx, master, noiseGain, humGain, analyser, timer };

    return () => {
      window.clearInterval(timer);
      ctx.close().catch(() => {});
      audioRef.current = null;
    };
  }, [active]);

  // Live micro-oscilloscope
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) return;

    let raf = 0;
    const buf = new Uint8Array(128);

    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx2d.fillStyle = "#0A0C0F";
      ctx2d.fillRect(0, 0, w, h);

      ctx2d.strokeStyle = "#222A33";
      ctx2d.lineWidth = 1;
      ctx2d.beginPath();
      ctx2d.moveTo(0, h / 2);
      ctx2d.lineTo(w, h / 2);
      ctx2d.stroke();

      ctx2d.strokeStyle = thermalColor(stateRef.current.health);
      ctx2d.lineWidth = 1.5;
      ctx2d.beginPath();

      if (active && audioRef.current) {
        audioRef.current.analyser.getByteTimeDomainData(buf);
        for (let i = 0; i < buf.length; i++) {
          const x = (i / (buf.length - 1)) * w;
          const y = (buf[i] / 255) * h;
          if (i === 0) ctx2d.moveTo(x, y);
          else ctx2d.lineTo(x, y);
        }
      } else {
        ctx2d.moveTo(0, h / 2);
        ctx2d.lineTo(w, h / 2);
      }
      ctx2d.stroke();
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [active]);

  return (
    <div className="pointer-events-auto border border-hairline bg-surface p-2.5 text-xs rounded-[2px] w-72">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-pressed={active}
            onClick={() => setActive(v => !v)}
            className={`border px-2 py-0.5 font-mono text-[11px] rounded-[2px] ${
              active ? "border-cool bg-cool/15 text-cool" : "border-hairline text-ink hover:border-cool"
            }`}
          >
            {active ? "Audio: ON" : "Stethoscope"}
          </button>
          <span className="font-mono text-[10px] text-muted">SLOWED ×{SLOW_FACTOR}</span>
        </div>
        <button
          type="button"
          onClick={() => setMode(m => (m === "full" ? "isolate" : "full"))}
          className="border border-hairline px-2 py-0.5 font-mono text-[10px] text-muted hover:text-ink rounded-[2px]"
          title="Switch between full housing hum and isolated defect clicks"
        >
          {mode === "full" ? "Full" : "Isolate defect"}
        </button>
      </div>

      <canvas ref={canvasRef} width={264} height={32} className="mt-2 h-8 w-full border border-hairline rounded-[2px]" />

      <div className="mt-1.5 flex items-center justify-between gap-2 font-mono text-[10px] text-muted">
        <span className="truncate">{formatRaceLabel(faultLocation)}</span>
        <label className="flex items-center gap-1.5">
          <span>Vol</span>
          <input
            aria-label="Stethoscope volume"
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={volume}
            onChange={e => setVolume(Number(e.target.value))}
            className="w-16"
          />
        </label>
      </div>
    </div>
  );
}
