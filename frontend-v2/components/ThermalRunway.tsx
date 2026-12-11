"use client";

import { useRef, useState } from "react";
import { formatInr, thermalColor, type State } from "@/lib/api";
import { Term } from "./Term";

export function ThermalRunway({
  timeline,
  cursor,
  onCursorChange,
  playing,
  onTogglePlay,
  speed,
  onCycleSpeed,
  compareTimeline,
  compareName,
}: {
  timeline: State[];
  cursor: number;
  onCursorChange: (next: number) => void;
  playing: boolean;
  onTogglePlay: () => void;
  speed: number;
  onCycleSpeed: (dir: -1 | 1) => void;
  compareTimeline?: State[];
  compareName?: string;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [dragging, setDragging] = useState(false);

  const current = timeline[cursor];
  const lastCursor = Math.max(1, timeline.length - 1);
  const now = current?.asof_hours ?? cursor;
  const maxHour = Math.max(
    lastCursor,
    now + (current?.rul_upper_hours ?? 15) + 12,
    (current?.recommended_service_at_hours ?? 0) + 15,
  );

  // SVG coordinate system: width 1000, upper track height 84, lower cost curve height 54
  const padL = 16;
  const padR = 16;
  const plotW = 1000 - padL - padR;
  const xOf = (hour: number) => padL + (Math.max(0, Math.min(maxHour, hour)) / maxHour) * plotW;

  const scrubFromClientX = (clientX: number) => {
    const el = svgRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const relX = ((clientX - rect.left) / rect.width) * 1000;
    const ratio = Math.max(0, Math.min(1, (relX - padL) / plotW));
    // Map cursor across 0..lastCursor directly across the track's full width or timeline span
    const hourVal = ratio * maxHour;
    const clampedCursor = Math.max(0, Math.min(lastCursor, Math.round(hourVal)));
    onCursorChange(clampedCursor);
  };

  // Past HI points up to cursor
  const pastPoints = timeline.filter(p => p.cursor <= cursor && p.health_index !== null);
  const compareCurrent = compareTimeline?.[cursor];
  const comparePast = (compareTimeline ?? []).filter(p => p.cursor <= cursor && p.health_index !== null);
  const comparePath =
    comparePast.length > 1
      ? comparePast
          .map((pt, idx) => {
            const x = xOf(pt.asof_hours ?? pt.cursor);
            const y = 74 - Math.min(1.2, pt.health_index ?? 0) * 44;
            return `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(" ")
      : "";
  const compareSvc = compareCurrent?.recommended_service_at_hours ?? null;
  const loHour =
    current?.rul_lower_hours !== null && current?.rul_lower_hours !== undefined
      ? now + current.rul_lower_hours
      : null;
  const medHour =
    current?.rul_median_hours !== null && current?.rul_median_hours !== undefined
      ? now + current.rul_median_hours
      : null;
  const hiHour =
    current?.rul_upper_hours !== null && current?.rul_upper_hours !== undefined
      ? now + current.rul_upper_hours
      : null;
  const svcHour = current?.recommended_service_at_hours ?? null;

  // Cost curve geometry (mapped onto the same hour X axis underneath)
  const curve = current?.cost_curve ?? [];
  const minCost = curve.length ? Math.min(...curve.map(p => p[1])) : 0;
  const maxCost = curve.length ? Math.max(...curve.map(p => p[1])) : 1;
  const costSpan = Math.max(1, maxCost - minCost);
  const yCost = (c: number) => 136 - ((c - minCost) / costSpan) * 34;
  const costPath =
    curve.length > 1
      ? curve
          .map(([t, c], i) => `${i === 0 ? "M" : "L"}${xOf(t).toFixed(1)},${yCost(c).toFixed(1)}`)
          .join(" ")
      : "";
  const minPoint =
    curve.length > 0
      ? curve.reduce((best, p) => (p[1] < best[1] ? p : best), curve[0])
      : null;

  return (
    <section
      aria-label="Thermal runway and time scrubber"
      className="border-t border-hairline bg-surface px-4 py-2.5"
    >
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={playing ? "Pause replay" : "Play replay"}
            className={`border px-2.5 py-1 font-mono text-xs rounded-[2px] ${
              playing ? "border-cool bg-cool/15 text-cool" : "border-hairline text-ink hover:border-cool"
            }`}
          >
            {playing ? "PAUSE" : "PLAY"}
          </button>
          <button
            type="button"
            aria-label="Step back one hour"
            onClick={() => onCursorChange(Math.max(0, cursor - 1))}
            className="border border-hairline px-2 py-1 font-mono text-xs text-muted hover:text-ink rounded-[2px]"
          >
            -1h
          </button>
          <button
            type="button"
            aria-label="Step forward one hour"
            onClick={() => onCursorChange(Math.min(lastCursor, cursor + 1))}
            className="border border-hairline px-2 py-1 font-mono text-xs text-muted hover:text-ink rounded-[2px]"
          >
            +1h
          </button>
          <div className="flex items-center border border-hairline rounded-[2px]">
            <button
              type="button"
              aria-label="Decrease speed"
              onClick={() => onCycleSpeed(-1)}
              className="px-1.5 py-1 font-mono text-[11px] text-muted hover:text-ink"
            >
              [
            </button>
            <span className="px-1.5 font-mono text-[11px] text-ink">{speed}×</span>
            <button
              type="button"
              aria-label="Increase speed"
              onClick={() => onCycleSpeed(1)}
              className="px-1.5 py-1 font-mono text-[11px] text-muted hover:text-ink"
            >
              ]
            </button>
          </div>
          <span className="font-mono text-xs text-ink">
            NOW <span className="text-cool">{now.toFixed(0)} h</span> / {lastCursor} h
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-4 font-mono text-[11px] text-muted">
          {compareCurrent && compareName && (
            <span className="border border-hairline bg-bg px-2 py-0.5 text-ink rounded-[2px]">
              VS <span className="text-cool">{compareName}</span> · {compareCurrent.status} · HI{" "}
              {compareCurrent.health_index?.toFixed(3) ?? "—"}
              {compareCurrent.recommended_service_at_hours !== null && (
                <> · SVC {compareCurrent.recommended_service_at_hours.toFixed(1)}h</>
              )}
            </span>
          )}
          <span>
            <Term k="HI">Past HI</Term> thermal line
          </span>
          <span>
            <span className="inline-block h-2 w-2 bg-cool/40 mr-1" />
            <Term k="90% Window">90% window</Term>
          </span>
          <span>
            <span className="inline-block h-2 w-2 rotate-45 bg-ink mr-1" />
            Optimal service
          </span>
          <span>
            <span className="inline-block h-2 w-2 bg-ember/50 mr-1" />
            Failure / delay zone
          </span>
        </div>
      </div>

      {/* Custom SVG Runway + Cost-vs-Service Curve + Interactive Scrubber */}
      <svg
        ref={svgRef}
        viewBox="0 0 1000 148"
        className="h-32 w-full cursor-ew-resize touch-none select-none"
        role="slider"
        tabIndex={0}
        aria-label="Time cursor runway scrubber"
        aria-valuemin={0}
        aria-valuemax={lastCursor}
        aria-valuenow={cursor}
        onKeyDown={e => {
          if (e.key === "ArrowLeft") onCursorChange(Math.max(0, cursor - 1));
          if (e.key === "ArrowRight") onCursorChange(Math.min(lastCursor, cursor + 1));
        }}
        onPointerDown={e => {
          setDragging(true);
          e.currentTarget.setPointerCapture(e.pointerId);
          scrubFromClientX(e.clientX);
        }}
        onPointerMove={e => {
          if (dragging) scrubFromClientX(e.clientX);
        }}
        onPointerUp={e => {
          setDragging(false);
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        }}
      >
        <defs>
          <pattern id="failHatch" width="8" height="8" patternTransform="rotate(45)" patternUnits="userSpaceOnUse">
            <line x1="0" y1="0" x2="0" y2="8" stroke="#FF5A36" strokeOpacity="0.35" strokeWidth="2" />
          </pattern>
        </defs>

        {/* Upper Runway Frame */}
        <rect x={padL} y={14} width={plotW} height={64} fill="#0A0C0F" stroke="#222A33" strokeWidth="1" />

        {/* Baseline 0..20 indicator */}
        <rect x={padL} y={14} width={Math.max(0, xOf(19) - padL)} height={64} fill="#10141A" />
        <text x={padL + 6} y={26} fill="#8793A1" fontSize="9" fontFamily="var(--font-geist-mono)">
          BASELINE 0–19h
        </text>

        {/* Hatched failure zone past upper bound (or past service diamond) */}
        {hiHour !== null && (
          <rect
            x={xOf(hiHour)}
            y={14}
            width={Math.max(0, padL + plotW - xOf(hiHour))}
            height={64}
            fill="url(#failHatch)"
          />
        )}

        {/* 90% Conformal Failure Window Band */}
        {loHour !== null && hiHour !== null && (
          <rect
            x={xOf(loHour)}
            y={22}
            width={Math.max(4, xOf(hiHour) - xOf(loHour))}
            height={48}
            fill={thermalColor(current?.health_index)}
            fillOpacity={0.2}
            stroke={thermalColor(current?.health_index)}
            strokeWidth="1"
            strokeDasharray="3 2"
          />
        )}

        {/* Median RUL Tick */}
        {medHour !== null && (
          <g>
            <line x1={xOf(medHour)} y1={20} x2={xOf(medHour)} y2={72} stroke="#E8ECF1" strokeWidth="1" strokeDasharray="2 2" />
            <text x={xOf(medHour) + 4} y={32} fill="#8793A1" fontSize="9" fontFamily="var(--font-geist-mono)">
              MED {medHour.toFixed(1)}h
            </text>
          </g>
        )}

        {/* Counterfactual comparison HI line (bright dashed) + service marker */}
        {comparePath && (
          <g>
            <path d={comparePath} fill="none" stroke="#E8ECF1" strokeOpacity="0.85" strokeWidth="2" strokeDasharray="5 3" />
            {compareSvc !== null && (
              <g transform={`translate(${xOf(compareSvc)}, 46)`}>
                <polygon points="0,-6 6,0 0,6 -6,0" fill="none" stroke="#E8ECF1" strokeWidth="1.5" />
                <text x={0} y={16} textAnchor="middle" fill="#E8ECF1" fontSize="8.5" fontFamily="var(--font-geist-mono)">
                  CMP {compareSvc.toFixed(1)}h
                </text>
              </g>
            )}
          </g>
        )}

        {/* Past HI trajectory colored segment-by-segment along thermal ramp */}
        {pastPoints.map((pt, idx) => {
          if (idx === 0) return null;
          const prev = pastPoints[idx - 1];
          const y1 = 74 - Math.min(1.2, prev.health_index ?? 0) * 44;
          const y2 = 74 - Math.min(1.2, pt.health_index ?? 0) * 44;
          return (
            <line
              key={pt.cursor}
              x1={xOf(prev.asof_hours ?? prev.cursor)}
              y1={y1}
              x2={xOf(pt.asof_hours ?? pt.cursor)}
              y2={y2}
              stroke={thermalColor(pt.health_index)}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          );
        })}

        {/* Recommended Service Diamond */}
        {svcHour !== null && (
          <g transform={`translate(${xOf(svcHour)}, 46)`}>
            <polygon points="0,-7 7,0 0,7 -7,0" fill="#E8ECF1" stroke="#0A0C0F" strokeWidth="1.5" />
            <text x={0} y={-11} textAnchor="middle" fill="#E8ECF1" fontSize="9" fontFamily="var(--font-geist-mono)">
              SVC {svcHour.toFixed(1)}h
            </text>
          </g>
        )}

        {/* NOW cursor line */}
        <line x1={xOf(now)} y1={8} x2={xOf(now)} y2={140} stroke="#2DD4BF" strokeWidth="1.5" />
        <rect x={xOf(now) - 18} y={2} width={36} height={12} fill="#2DD4BF" rx="1" />
        <text x={xOf(now)} y={11} textAnchor="middle" fill="#0A0C0F" fontSize="8.5" fontWeight="700" fontFamily="var(--font-geist-mono)">
          NOW
        </text>

        {/* Lower Panel: Cost-vs-Service-Time Curve */}
        <rect x={padL} y={88} width={plotW} height={52} fill="#0A0C0F" stroke="#222A33" strokeWidth="1" />
        <text x={padL + 6} y={99} fill="#8793A1" fontSize="9" fontFamily="var(--font-geist-mono)">
          EXPECTED COST VS SERVICE HOUR
        </text>
        {costPath && (
          <path d={costPath} fill="none" stroke="#F5B83D" strokeWidth="1.8" />
        )}
        {minPoint && (
          <g>
            <circle cx={xOf(minPoint[0])} cy={yCost(minPoint[1])} r="3.5" fill="#2DD4BF" stroke="#0A0C0F" strokeWidth="1" />
            <text
              x={Math.min(915, xOf(minPoint[0]) + 7)}
              y={Math.max(103, yCost(minPoint[1]) + 3)}
              fill="#2DD4BF"
              fontSize="9"
              fontFamily="var(--font-geist-mono)"
            >
              MIN {formatInr(minPoint[1])} @ {minPoint[0].toFixed(1)}h
            </text>
          </g>
        )}
      </svg>
    </section>
  );
}
