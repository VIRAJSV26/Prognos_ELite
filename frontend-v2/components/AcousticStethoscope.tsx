"use client";

import { useEffect, useRef, useState } from "react";
import { DISPLAY_SLOW_FACTOR } from "@/lib/api";

export function AcousticStethoscope({
  health,
  rmsMultiple,
  faultLocation,
  rpm,
}: {
  health: number | null;
  rmsMultiple: number;
  faultLocation?: string;
  rpm?: number;
}) {
  const [active, setActive] = useState(false);

  const audioRef = useRef<{
    ctx: AudioContext;
    master: GainNode;
    noiseGain: GainNode;
    humGain: GainNode;
    timer: number;
  } | null>(null);

  const stateRef = useRef({ health, rmsMultiple, faultLocation, rpm });
  stateRef.current = { health, rmsMultiple, faultLocation, rpm };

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
    master.gain.value = 0.45;
    master.connect(ctx.destination);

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

    const humOsc = ctx.createOscillator();
    humOsc.type = "triangle";
    humOsc.frequency.value = 55;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.05;
    humOsc.connect(humGain);
    humGain.connect(master);
    humOsc.start();

    let nextImpactTime = ctx.currentTime + 0.02;
    let phase = 0;
    const timer = window.setInterval(() => {
      const s = stateRef.current;
      const hi = Math.max(0, s.health ?? 0);

      humGain.gain.setTargetAtTime(0.05, ctx.currentTime, 0.04);
      noiseGain.gain.setTargetAtTime(
        Math.min(0.22, 0.025 + Math.max(0, s.rmsMultiple - 1) * 0.04),
        ctx.currentTime,
        0.04,
      );

      const loc = s.faultLocation;
      const hasFault = (loc === "bpfo" || loc === "bpfi" || loc === "bsf") && hi >= 0.06;
      const effRpm = s.rpm && s.rpm > 0 ? s.rpm : 0;
      if (!hasFault || effRpm <= 0) {
        nextImpactTime = ctx.currentTime + 0.05;
        return;
      }

      const baseHz = loc === "bpfi" ? 360 : loc === "bsf" ? 144 : 240;
      const audibleHz = (baseHz * (effRpm / 3600)) / DISPLAY_SLOW_FACTOR;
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

    audioRef.current = { ctx, master, noiseGain, humGain, timer };

    return () => {
      window.clearInterval(timer);
      ctx.close().catch(() => {});
      audioRef.current = null;
    };
  }, [active]);

  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={() => setActive(v => !v)}
      className={`pointer-events-auto border px-2.5 py-1 font-mono text-[11px] rounded-[2px] ${
        active ? "border-cool bg-cool/15 text-cool" : "border-hairline bg-surface text-ink hover:border-cool"
      }`}
    >
      {active ? `Mute (synthetic, slowed ×${DISPLAY_SLOW_FACTOR})` : `Listen (synthetic, slowed ×${DISPLAY_SLOW_FACTOR})`}
    </button>
  );
}
