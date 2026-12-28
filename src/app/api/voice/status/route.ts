import { NextResponse } from "next/server";
import { requireVoiceStaff } from "@/lib/voice/auth";
import { getProvider } from "@/lib/voice/provider";
import { budgetState } from "@/lib/voice/budget";

export const runtime = "nodejs";

/** Whether the voice provider is connected, the automatic-calling switch and the budget. Never returns a key. */
export async function GET() {
  const who = await requireVoiceStaff();
  if (who instanceof NextResponse) return who;
  const name = process.env.VOICE_PROVIDER === "mock" ? "mock" : "sarvam";
  const b = await budgetState(who.admin);
  const [{ count: waiting }, { count: callbacks }] = await Promise.all([
    who.admin.from("voice_calls").select("id", { count: "exact", head: true }).eq("status", "queued"),
    who.admin.from("voice_calls").select("id", { count: "exact", head: true }).eq("status", "queued").eq("is_callback", true),
  ]);
  return NextResponse.json({
    provider: name,
    connected: getProvider(name).configured(),
    webhookSecretSet: !!process.env.VOICE_WEBHOOK_SECRET,
    isAdmin: who.role === "admin",
    enabled: b.settings.enabled,
    dailyBudget: b.settings.daily_budget_inr,
    available: Math.round(b.available),
    spentToday: Math.round(b.spentToday),
    spentTotal: Math.round(b.spent),
    days: b.days,
    waiting: waiting ?? 0,
    callbacks: callbacks ?? 0,
    profileConnected: getProvider(name).configured("profile"),
    paidAiFrom: b.settings.paid_ai_from,
  });
}
