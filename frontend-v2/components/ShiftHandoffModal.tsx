"use client";

import { useEffect, useState } from "react";
import { buildVerdict, formatInr, formatRaceLabel, statusColor, type State } from "@/lib/api";

export function ShiftHandoffModal({
  open,
  onClose,
  state,
  machineId,
  machineName,
}: {
  open: boolean;
  onClose: () => void;
  state: State;
  machineId: string;
  machineName: string;
}) {
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const verdict = buildVerdict(state, machineName);
  const asof = state.asof_hours ?? state.cursor;
  const col = statusColor(state.status);

  const briefMarkdown = [
    `# Prognos Shift Handoff — ${machineName} (${machineId})`,
    `- **Causal Cursor:** Hour ${asof} (snapshots 0..${state.cursor} only)`,
    `- **Data Source:** ${state.data_source ?? "SYNTHETIC"} (${state.preset_name ?? "SKF 6205-2RS · 3600 RPM"})`,
    `- **Status:** ${state.status} · **Health Index:** ${state.health_index?.toFixed(3) ?? "Baseline"}`,
    `- **Diagnosed Zone:** ${formatRaceLabel(state.localisation?.location)}`,
    `- **90% RUL Window:** ${state.rul_lower_hours !== null ? `${state.rul_lower_hours.toFixed(1)}–${state.rul_upper_hours?.toFixed(1)} h` : "Pending baseline"}`,
    `- **Service By:** ${state.recommended_service_at_hours !== null ? `Hour ${state.recommended_service_at_hours.toFixed(1)}` : "Baseline"}`,
    `- **Expected Cost / Saved vs 3d Wait:** ${formatInr(state.expected_cost)} / ${formatInr(verdict.saved)}`,
    `- **Verdict:** ${verdict.sentence}`,
    note.trim() ? `- **Operator Note:** ${note.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(briefMarkdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  const handleDownloadJson = () => {
    const payload = {
      generated_at: new Date().toISOString(),
      machine_id: machineId,
      machine_name: machineName,
      causal_cursor: state.cursor,
      data_source: state.data_source ?? "SYNTHETIC",
      status: state.status,
      health_index: state.health_index,
      rul_window_hours: [state.rul_lower_hours, state.rul_median_hours, state.rul_upper_hours],
      recommended_service_at_hours: state.recommended_service_at_hours,
      expected_cost_inr: state.expected_cost,
      saved_vs_3d_wait_inr: verdict.saved,
      verdict: verdict.sentence,
      operator_note: note.trim() || null,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${machineId}-handoff-h${state.cursor}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-bg/80 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Immutable Shift Handoff Snapshot"
        className="w-full max-w-lg border border-hairline bg-surface p-5 text-xs text-ink rounded-[2px]"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-hairline pb-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-wider text-cool">
              Immutable Causal Snapshot · Hour {asof}
            </p>
            <h2 className="mt-0.5 text-lg font-semibold">Shift Handoff Brief · {machineName}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="border border-hairline px-2.5 py-1 text-xs text-muted hover:text-ink rounded-[2px]"
          >
            Close
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 border border-hairline bg-bg p-3 font-mono text-[11px] rounded-[2px]">
          <div>
            <span className="text-muted">Status:</span>{" "}
            <strong style={{ color: col }}>{state.status}</strong>
          </div>
          <div>
            <span className="text-muted">HI:</span>{" "}
            <strong className="text-ink">{state.health_index?.toFixed(3) ?? "Baseline"}</strong>
          </div>
          <div>
            <span className="text-muted">Zone:</span>{" "}
            <strong className="text-ink">{formatRaceLabel(state.localisation?.location)}</strong>
          </div>
          <div>
            <span className="text-muted">Service by:</span>{" "}
            <strong className="text-ink">
              {state.recommended_service_at_hours !== null ? `Hour ${state.recommended_service_at_hours.toFixed(1)}` : "Baseline"}
            </strong>
          </div>
          <div>
            <span className="text-muted">90% RUL:</span>{" "}
            <strong className="text-ink">
              {state.rul_lower_hours !== null ? `${state.rul_lower_hours.toFixed(1)}–${state.rul_upper_hours?.toFixed(1)} h` : "Pending"}
            </strong>
          </div>
          <div>
            <span className="text-muted">Saved vs wait:</span>{" "}
            <strong className="text-cool">{formatInr(verdict.saved)}</strong>
          </div>
        </div>

        <p className="mt-3 text-sm leading-snug text-ink">{verdict.sentence}</p>

        <label className="mt-4 block font-mono text-[10px] uppercase tracking-wider text-muted">
          Shift Operator Note (optional)
          <textarea
            rows={2}
            value={note}
            onChange={e => setNote(e.target.value)}
            placeholder="e.g. Crew B briefed; spare SKF 6205 staged at Bay 2."
            className="mt-1 w-full border border-hairline bg-bg p-2 font-sans text-xs text-ink rounded-[2px]"
          />
        </label>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="border border-hairline bg-bg px-3 py-1.5 font-mono text-xs text-ink hover:border-cool rounded-[2px]"
          >
            {copied ? "Copied Markdown" : "Copy Markdown"}
          </button>
          <button
            type="button"
            onClick={handleDownloadJson}
            className="border border-hairline bg-bg px-3 py-1.5 font-mono text-xs text-ink hover:border-cool rounded-[2px]"
          >
            Download JSON
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="border border-cool bg-cool/15 px-3 py-1.5 font-mono text-xs text-cool rounded-[2px]"
          >
            Print Brief
          </button>
        </div>
      </div>
    </div>
  );
}
