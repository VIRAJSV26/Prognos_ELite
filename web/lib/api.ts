export const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

export async function getJson<T>(path: string): Promise<T> {
  const route = path.startsWith("/api/") ? path : `/api${path}`;
  const response = await fetch(`${apiBase}${route}`, { cache: "no-store" });
  if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
  return response.json() as Promise<T>;
}

export type State = {
  machine_id?: string;
  name?: string;
  source_bearing?: string;
  preset_name?: string;
  data_source?: string;
  rpm?: number;
  bore_mm?: number;
  outer_diameter_mm?: number;
  pitch_diameter_mm?: number;
  roller_diameter_mm?: number;
  roller_count?: number;
  contact_angle_deg?: number;
  cursor: number;
  asof_hours?: number;
  status: string;
  health_index: number | null;
  onset_cursor: number | null;
  rul_method?: string;
  challenger_status?: string;
  localisation?: { location: string; scores: Record<string, number>; margin: number };
  onset_threshold: number | null;
  rul_median_hours: number | null;
  rul_lower_hours: number | null;
  rul_upper_hours: number | null;
  recommended_service_at_hours: number | null;
  service_in_hours?: number | null;
  lead_time_hours?: number;
  expected_cost: number | null;
  cost_of_waiting_3_days: number | null;
  money_saved_vs_waiting?: number | null;
  cost_curve: [number, number][];
  evidence: Record<string, number>;
  reason?: string;
};

export type Machine = {
  id: string;
  name: string;
  source_bearing: string;
  preset_name?: string;
  data_source?: string;
  fleet_asof?: number;
  snapshot_count: number;
  state: State;
};

export type Spectrum = {
  frequencies_hz: number[];
  current_amplitude: number[];
  baseline_amplitude: number[];
  fault_frequency_markers_hz: Record<string, number>;
};

export const rupee = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

export const FAULT_LABELS: Record<string, string> = {
  bpfo: "outer race (BPFO)",
  bpfi: "inner race (BPFI)",
  bsf: "rolling element (BSF)",
  ftf: "cage (FTF)",
};

export function formatFaultLocation(loc: string | undefined, isSynthetic = true): string {
  if (!loc || loc === "unresolved") {
    return isSynthetic ? "No fault peak above baseline" : "Unresolved";
  }
  return FAULT_LABELS[loc] ?? loc.toUpperCase();
}

export function buildVerdict(state: State, machineName: string): {
  headline: string;
  detail: string;
  actionShort: string;
  saved: number;
} {
  const isSynthetic = (state.data_source ?? "SYNTHETIC") === "SYNTHETIC";
  const faultText = formatFaultLocation(state.localisation?.location, isSynthetic);
  const asof = state.asof_hours ?? state.cursor;
  if (state.recommended_service_at_hours === null || state.rul_lower_hours === null || state.rul_upper_hours === null) {
    return {
      headline: `${machineName} is collecting its initial healthy baseline (${state.cursor + 1} / 20 hours).`,
      detail: "Status is Healthy while baseline vibration reference is recorded. Advance past hour 20 to compute RUL and service timing.",
      actionShort: "Continue baseline collection",
      saved: 0,
    };
  }
  const lower = state.rul_lower_hours;
  const upper = state.rul_upper_hours;
  const svcAt = state.recommended_service_at_hours;
  const svcIn = Math.max(0, state.service_in_hours ?? svcAt - asof);
  const saved = Math.max(0, state.money_saved_vs_waiting ?? ((state.cost_of_waiting_3_days ?? 0) - (state.expected_cost ?? 0)));
  const savedText = rupee.format(saved);
  const windowText = `${lower.toFixed(1)}–${upper.toFixed(1)} h`;

  if (state.status === "Critical") {
    const when = svcIn <= 0.5 ? `immediately (hour ${svcAt.toFixed(1)})` : `by hour ${svcAt.toFixed(1)} (in ${svcIn.toFixed(1)} h)`;
    return {
      headline: `Critical: Service ${machineName} ${when} to avoid ${savedText} in unplanned failure exposure.`,
      detail: `Sustained wear detected on the ${faultText} with a 90% RUL window of ${windowText}. Acting now keeps expected cost at ${rupee.format(state.expected_cost ?? 0)} instead of ${rupee.format(state.cost_of_waiting_3_days ?? 0)} if delayed 3 days.`,
      actionShort: svcIn <= 0.5 ? `Service immediately · saves ${savedText}` : `Service in ${svcIn.toFixed(1)} h · saves ${savedText}`,
      saved,
    };
  }
  if (state.status === "Alert") {
    return {
      headline: `Alert: Schedule ${machineName} service by hour ${svcAt.toFixed(1)} (in ${svcIn.toFixed(1)} h) — saves ${savedText} vs waiting.`,
      detail: `Vibration energy is elevated on the ${faultText} (HI ${state.health_index?.toFixed(2) ?? "—"}) with ${windowText} estimated remaining life.`,
      actionShort: `Schedule by hour ${svcAt.toFixed(1)} · saves ${savedText}`,
      saved,
    };
  }
  if (state.status === "Watch") {
    return {
      headline: `Watch: Early wear spotted on ${machineName}; plan service by hour ${svcAt.toFixed(1)} (in ${svcIn.toFixed(1)} h).`,
      detail: `Early sustained change on ${faultText}. Current 90% RUL window is ${windowText}; planned service avoids ${savedText} in delay risk.`,
      actionShort: `Plan for hour ${svcAt.toFixed(1)} · saves ${savedText}`,
      saved,
    };
  }
  return {
    headline: `Healthy: ${machineName} is operating normally; next planned check at hour ${svcAt.toFixed(1)} (in ${svcIn.toFixed(1)} h).`,
    detail: `No sustained degradation onset yet (${faultText}). Estimated 90% RUL window is ${windowText}; timely planning avoids ${savedText} in late-service risk.`,
    actionShort: `Normal · next check in ${svcIn.toFixed(1)} h`,
    saved,
  };
}

export const GLOSSARY: Record<string, { label: string; text: string }> = {
  "RUL": {
    label: "Remaining Useful Life (RUL)",
    text: "Estimated operating hours left before the bearing reaches the calibrated failure threshold, assuming current operating conditions.",
  },
  "90% Conformal Window": {
    label: "90% Conformal RUL Window",
    text: "Lower-to-upper hour range calibrated from past bearing residuals so true failure falls inside roughly 90% of the time; narrows as failure nears.",
  },
  "Health Index": {
    label: "Health Index (HI)",
    text: "Dimensionless wear score scaled to this bearing's initial healthy baseline (0 = baseline healthy, 1.0 = calibrated failure threshold).",
  },
  "Onset": {
    label: "Sustained Onset",
    text: "First operating hour where Health Index stays above baseline + 3σ for 5 consecutive snapshots, filtering out one-off noise spikes.",
  },
  "BPFO": {
    label: "BPFO (Outer Race Fault Frequency)",
    text: "Ball Pass Frequency Outer — rate at which rollers strike a defect on the stationary outer race.",
  },
  "BPFI": {
    label: "BPFI (Inner Race Fault Frequency)",
    text: "Ball Pass Frequency Inner — rate at which rollers strike a defect on the rotating inner race.",
  },
  "BSF": {
    label: "BSF (Ball / Roller Spin Frequency)",
    text: "Rate at which a flaw on a rolling element strikes the inner and outer races.",
  },
  "FTF": {
    label: "FTF (Fundamental Train / Cage Frequency)",
    text: "Rotational frequency of the bearing cage carrying the rollers around the shaft.",
  },
  "RMS": {
    label: "RMS Vibration",
    text: "Root-mean-square vibration amplitude; tracks overall mechanical energy and shaft shake.",
  },
  "Kurtosis": {
    label: "Kurtosis",
    text: "Peakedness of the vibration waveform; sharp bearing impacts raise kurtosis even before overall RMS climbs.",
  },
  "Crest Factor": {
    label: "Crest Factor",
    text: "Ratio of peak impact amplitude to RMS; useful for catching early spall impacts.",
  },
  "Envelope Spectrum": {
    label: "Envelope Spectrum",
    text: "FFT of the filtered high-frequency Hilbert envelope, revealing repetitive bearing impact rates (BPFO, BPFI, BSF).",
  },
};
