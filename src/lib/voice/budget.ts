import type { SupabaseClient } from "@supabase/supabase-js";

// The daily calling budget. Each day adds the daily amount; whatever is not spent stays available the next day (carry
// forward), so available = daily amount x days since the start - everything spent so far - what calls in flight may cost.

export const EST_CALL_MINUTES = 7;
const IST_MS = 5.5 * 3600 * 1000;
const DAY = 86_400_000;

export type VoiceSettings = { enabled: boolean; daily_budget_inr: number; rate_per_min_inr: number; budget_start: string; paid_ai_from: string | null };
export type BudgetState = {
  settings: VoiceSettings;
  /** Days counted so far, today included. */
  days: number;
  granted: number;
  spent: number;
  spentToday: number;
  inFlight: number;
  available: number;
  /** What one call is assumed to cost before its real length is known. */
  reservePerCall: number;
};

const istDay = (d: Date) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);

export async function loadSettings(admin: SupabaseClient): Promise<VoiceSettings> {
  const { data } = await admin.from("voice_settings").select("enabled, daily_budget_inr, rate_per_min_inr, budget_start, paid_ai_from").eq("id", true).maybeSingle();
  const r = data as { enabled: boolean; daily_budget_inr: number | string; rate_per_min_inr: number | string; budget_start: string; paid_ai_from: string | null } | null;
  if (!r) return { enabled: false, daily_budget_inr: 400, rate_per_min_inr: 3.5, budget_start: istDay(new Date()), paid_ai_from: null };
  return { enabled: r.enabled, daily_budget_inr: Number(r.daily_budget_inr), rate_per_min_inr: Number(r.rate_per_min_inr), budget_start: r.budget_start, paid_ai_from: r.paid_ai_from ?? null };
}

/** What a finished call cost. The vendor bills by the started minute. A call nobody answered is counted as one minute until real usage shows otherwise, so the budget errs on the safe side. */
export function callCost(status: "completed" | "no_answer" | "failed", durationS: number | null | undefined, ratePerMin: number): number {
  if (status === "failed") return 0;
  if (status === "no_answer") return ratePerMin;
  return Math.max(1, Math.ceil((durationS ?? 0) / 60)) * ratePerMin;
}

export async function budgetState(admin: SupabaseClient, now = new Date()): Promise<BudgetState> {
  const settings = await loadSettings(admin);
  const todayStart = new Date(Date.parse(`${istDay(now)}T00:00:00Z`) - IST_MS);
  const days = Math.max(1, Math.floor((Date.parse(istDay(now)) - Date.parse(settings.budget_start)) / DAY) + 1);
  const { data } = await admin.rpc("voice_spend", { p_today_start: todayStart.toISOString() });
  const row = ((data ?? []) as { total: number | string; today: number | string; dialing: number }[])[0];
  const spent = Number(row?.total ?? 0);
  const reservePerCall = EST_CALL_MINUTES * settings.rate_per_min_inr;
  const inFlight = Number(row?.dialing ?? 0) * reservePerCall;
  const granted = settings.daily_budget_inr * days;
  return { settings, days, granted, spent, spentToday: Number(row?.today ?? 0), inFlight, available: Math.max(0, granted - spent - inFlight), reservePerCall };
}
