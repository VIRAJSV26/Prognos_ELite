export const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
export async function getJson<T>(path: string): Promise<T> {
  const route = path.startsWith("/api/") ? path : `/api${path}`;
  const response = await fetch(`${apiBase}${route}`, { cache: "no-store" });
  if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
  return response.json() as Promise<T>;
}
export type State = {
  cursor:number; status:string; health_index:number|null; onset_cursor:number|null;
  rul_method?:string;
  localisation?:{location:string;scores:Record<string,number>;margin:number};
  onset_threshold:number|null; rul_median_hours:number|null; rul_lower_hours:number|null;
  rul_upper_hours:number|null; recommended_service_at_hours:number|null;
  expected_cost:number|null; cost_of_waiting_3_days:number|null; cost_curve:[number,number][];
  evidence:Record<string,number>; reason?:string;
};
export type Spectrum = { frequencies_hz:number[]; current_amplitude:number[]; baseline_amplitude:number[]; fault_frequency_markers_hz:Record<string,number> };
