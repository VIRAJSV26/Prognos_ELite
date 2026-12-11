export const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
export const WAIT_H = 6;
export const DISPLAY_SLOW_FACTOR = 20;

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
  status: "Healthy" | "Watch" | "Alert" | "Critical" | string;
  health_index: number | null;
  onset_cursor: number | null;
  onset_threshold: number | null;
  rul_method?: string;
  challenger_status?: string;
  calibration_count?: number;
  sample_rate_hz?: number;
  baseline_count?: number;
  calibration_excluded_bearing?: boolean;
  rul_median_hours: number | null;
  rul_lower_hours: number | null;
  rul_upper_hours: number | null;
  recommended_service_at_hours: number | null;
  service_in_hours?: number | null;
  lead_time_hours?: number;
  expected_cost: number | null;
  wait_hours?: number;
  cost_of_waiting_6_hours: number | null;
  money_saved_vs_waiting?: number | null;
  cost_curve: [number, number][];
  localisation?: { location: string; scores: Record<string, number>; margin: number };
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

export type BenchmarkPayload = {
  status: string;
  dataset?: string;
  generated_at?: string;
  seed?: number;
  git_commit?: string;
  reason?: string;
  synthetic_fixture?: boolean;
  methods?: Record<string, { status: string; experimental?: boolean; data_source?: string; command?: string }>;
  hi_onset?: { data_source: string; mean_life_remaining_share: number; baseline_false_alarms_total: number };
  rul_truncation?: {
    data_source: string;
    bearing_count: number;
    exponential_mae_hours: number;
    naive_mae_hours: number;
    exponential_phm_score: number;
    naive_phm_score: number;
    coverage_at_90_test: number;
  };
  policy_costs?: { run_to_failure: number; fixed_calendar_70pct: number; cost_optimal: number; data_source?: string; bearing_count?: number };
  policy_sensitivity?: Record<string, { c_failure: number; run_to_failure: number; fixed_calendar_70pct: number; cost_optimal: number; data_source: string }>;
  coverage?: { nominal: number; empirical: number; mean_width_hours?: number | null; early_coverage?: number | null; middle_coverage?: number | null; late_coverage?: number | null; data_source?: string }[];
  ims_transfer?: { status: string; data_source: string; command?: string; prevented_failure_rate: number | null; bearings: { bearing_id: string; total_hours: number; life_remaining_share_at_onset: number; baseline_false_alarms: number; run_to_failure_cost: number; cost_optimal_cost: number; prevented_failure: boolean }[] };
  localisation?: { ims_status: string; ims_match_rate: number | null; ims_rows: { bearing_id: string; dataset: string; true_component: string; predicted_component: string; matched: boolean }[]; cwru_status: string; cwru_command?: string };
  bearings?: { bearing_id: string; mae: number; phm_score: number; coverage: number; data_source: string }[];
};

const COOL: [number, number, number] = [45, 212, 191];
const AMBER: [number, number, number] = [245, 184, 61];
const EMBER: [number, number, number] = [255, 90, 54];

function lerpRgb(a: [number, number, number], b: [number, number, number], t: number): string {
  const c = Math.max(0, Math.min(1, t));
  const r = Math.round(a[0] + (b[0] - a[0]) * c);
  const g = Math.round(a[1] + (b[1] - a[1]) * c);
  const bl = Math.round(a[2] + (b[2] - a[2]) * c);
  return `#${((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1)}`;
}

export function thermalColor(hi: number | null | undefined): string {
  const v = Math.max(0, Math.min(1, hi ?? 0));
  return v <= 0.5 ? lerpRgb(COOL, AMBER, v * 2) : lerpRgb(AMBER, EMBER, (v - 0.5) * 2);
}

export function statusColor(status: string): string {
  if (status === "Critical") return "#FF5A36";
  if (status === "Alert") return "#FF8538";
  if (status === "Watch") return "#F5B83D";
  return "#2DD4BF";
}

export function formatInr(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `₹${Math.round(value).toLocaleString("en-IN")}`;
}

export function formatCompactInr(value: number): string {
  if (value >= 100_000) return `₹${(value / 100_000).toFixed(2)} lakh`;
  return `₹${Math.round(value).toLocaleString("en-IN")}`;
}

export function formatRaceLabel(loc: string | undefined): string {
  if (loc === "bpfo") return "Outer race (BPFO)";
  if (loc === "bpfi") return "Inner race (BPFI)";
  if (loc === "bsf") return "Rolling element (BSF)";
  return "Baseline nominal";
}

/** Shaft & cage frequency readout from backend geometry config (never guessed). */
export function formatShaftCage(state: State): {
  rpmLabel: string;
  hudLine: string;
  slowedLabel: string;
} {
  const rpm = state.rpm;
  if (rpm === undefined || rpm === null || !Number.isFinite(rpm) || rpm <= 0) {
    return {
      rpmLabel: "RPM not recorded",
      hudLine: "RPM not recorded",
      slowedLabel: `display slowed ×${DISPLAY_SLOW_FACTOR} (RPM not recorded)`,
    };
  }
  const shaftHz = rpm / 60;
  const d = state.roller_diameter_mm;
  const D = state.pitch_diameter_mm;
  const phi = ((state.contact_angle_deg ?? 0) * Math.PI) / 180;
  const cageHz =
    d && D && D > 0 ? shaftHz * 0.5 * (1 - (d / D) * Math.cos(phi)) : null;
  const rpmText = Math.round(rpm).toLocaleString("en-US");
  return {
    rpmLabel: `${rpmText} RPM at last reading`,
    hudLine: `Shaft ${rpmText} RPM (${shaftHz.toFixed(1)} Hz)${cageHz !== null ? ` · Cage ${cageHz.toFixed(1)} Hz` : ""} · RPM at last reading`,
    slowedLabel: `display slowed ×${DISPLAY_SLOW_FACTOR} (real speed: ${rpmText} RPM)`,
  };
}

function interpCost(curve: [number, number][], targetHour: number, fallbackUpperCost: number): number {
  if (!curve.length) return fallbackUpperCost;
  if (targetHour <= curve[0][0]) return curve[0][1];
  if (targetHour >= curve[curve.length - 1][0]) return fallbackUpperCost;
  for (let i = 1; i < curve.length; i++) {
    const [t0, c0] = curve[i - 1];
    const [t1, c1] = curve[i];
    if (targetHour <= t1) {
      const alpha = (targetHour - t0) / Math.max(t1 - t0, 1e-9);
      return c0 + alpha * (c1 - c0);
    }
  }
  return fallbackUpperCost;
}

/**
 * Marginal cost of a 1 h delay from the cost engine:
 * E[cost(service in 1 h)] - E[cost(service now)], or null ("–") for Healthy machines.
 */
export function marginalDelayCost1h(state: State): number | null {
  if (state.status === "Healthy") return null;
  if (state.recommended_service_at_hours === null || state.expected_cost === null) return null;
  const svcNow = state.recommended_service_at_hours;
  const upperCost = state.cost_of_waiting_6_hours ?? state.expected_cost;
  const costIn1h = interpCost(state.cost_curve ?? [], svcNow + 1.0, upperCost);
  return Math.max(0, costIn1h - state.expected_cost);
}

export function waitingCostAtRisk(state: State): number {
  if (state.recommended_service_at_hours === null) return 0;
  return Math.max(
    0,
    state.money_saved_vs_waiting ?? ((state.cost_of_waiting_6_hours ?? 0) - (state.expected_cost ?? 0)),
  );
}

export function buildVerdict(state: State, machineName: string): {
  sentence: string;
  summaryLine: string;
  saved: number;
  marginal1h: number | null;
  serviceIn: number | null;
} {
  const asof = state.asof_hours ?? state.cursor;
  if (
    state.recommended_service_at_hours === null ||
    state.rul_lower_hours === null ||
    state.rul_upper_hours === null
  ) {
    return {
      sentence: `${machineName} is recording healthy baseline vibration (${state.cursor + 1}/20 h).`,
      summaryLine: `Baseline collection (${state.cursor + 1}/20 h)`,
      saved: 0,
      marginal1h: null,
      serviceIn: null,
    };
  }

  const lo = state.rul_lower_hours;
  const hi = state.rul_upper_hours;
  const svcIn = Math.max(0, state.service_in_hours ?? state.recommended_service_at_hours - asof);
  const saved = waitingCostAtRisk(state);
  const marginal1h = marginalDelayCost1h(state);
  const savedStr = formatCompactInr(saved);
  const winStr = `${lo.toFixed(1)}–${hi.toFixed(1)} h`;

  const loc = state.localisation?.location;
  const racePhrase =
    loc === "bpfo"
      ? "Outer race is wearing out."
      : loc === "bpfi"
        ? "Inner race is wearing out."
        : loc === "bsf"
          ? "Rolling element is wearing out."
          : "Bearing wear is progressing.";

  if (state.status === "Critical") {
    const act = svcIn <= 0.4 ? "Service immediately" : `Service within ${svcIn.toFixed(1)} h`;
    return {
      sentence: `${racePhrase} 90% target window ${winStr}. ${act} to save ${savedStr} if we wait ${WAIT_H} h.`,
      summaryLine: `${racePhrase} ${act}; saves ${savedStr}.`,
      saved,
      marginal1h,
      serviceIn: svcIn,
    };
  }
  if (state.status === "Alert") {
    return {
      sentence: `${racePhrase} 90% target window ${winStr}. Service within ${svcIn.toFixed(1)} h to save ${savedStr} vs waiting ${WAIT_H} h.`,
      summaryLine: `${racePhrase} Service within ${svcIn.toFixed(1)} h.`,
      saved,
      marginal1h,
      serviceIn: svcIn,
    };
  }
  if (state.status === "Watch") {
    return {
      sentence: `Early wear onset detected. 90% target window ${winStr}. Plan service in ${svcIn.toFixed(1)} h.`,
      summaryLine: `Early onset · plan service in ${svcIn.toFixed(1)} h.`,
      saved,
      marginal1h,
      serviceIn: svcIn,
    };
  }
  return {
    sentence: `Operating within baseline. 90% target window ${winStr}. Next scheduled check in ${svcIn.toFixed(1)} h.`,
    summaryLine: `Nominal · next check in ${svcIn.toFixed(1)} h.`,
    saved,
    marginal1h,
    serviceIn: svcIn,
  };
}

export const GLOSSARY: Record<string, { title: string; body: string }> = {
  HI: {
    title: "Health Index (HI)",
    body: "Baseline-normalized Mahalanobis vibration score. 0.0 is clean baseline; 1.0 is the calibrated failure threshold.",
  },
  RUL: {
    title: "Remaining Useful Life (RUL)",
    body: "Hours left before crossing the failure threshold under current load, derived causally from snapshots 0..k.",
  },
  "90% target window": {
    title: "90% Target Conformal Window",
    body: "Lower-to-upper hour range targeting 90% coverage from empirical relative residuals; measured coverage is below nominal on limited calibration bearings.",
  },
  Onset: {
    title: "Sustained Onset",
    body: "First hour where Health Index stays above baseline + 3σ for 5 consecutive snapshots.",
  },
  BPFO: {
    title: "BPFO · Outer Race",
    body: "Ball Pass Frequency Outer — impact rate as rollers cross a stationary outer-race defect.",
  },
  BPFI: {
    title: "BPFI · Inner Race",
    body: "Ball Pass Frequency Inner — impact rate as rollers cross a rotating inner-race defect.",
  },
  BSF: {
    title: "BSF · Rolling Element",
    body: "Ball Spin Frequency — rate at which a flaw on a rolling element contacts either race.",
  },
  FTF: {
    title: "FTF · Cage Speed",
    body: "Fundamental Train Frequency — rotational speed of the bearing cage carrying the rollers.",
  },
  RMS: {
    title: "RMS Vibration",
    body: "Root-mean-square vibration amplitude driving mechanical shake energy.",
  },
  Kurtosis: {
    title: "Kurtosis",
    body: "Impulsiveness of the waveform; sharp micro-spalls spike kurtosis early.",
  },
  "Crest Factor": {
    title: "Crest Factor",
    body: "Peak-to-RMS ratio highlighting repetitive shock impacts over steady noise.",
  },
};
