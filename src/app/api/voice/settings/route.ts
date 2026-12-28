import { NextResponse } from "next/server";
import { requireVoiceStaff } from "@/lib/voice/auth";

export const runtime = "nodejs";

/** Switch automatic calling on or off and set the daily budget. Admin only. */
export async function POST(req: Request) {
  const who = await requireVoiceStaff();
  if (who instanceof NextResponse) return who;
  if (who.role !== "admin") return NextResponse.json({ error: "Only an admin can change this" }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { enabled?: unknown; dailyBudget?: unknown; paidAi?: unknown };
  const patch: Record<string, unknown> = { updated_by: who.userId, updated_at: new Date().toISOString() };
  if (typeof b.enabled === "boolean") patch.enabled = b.enabled;
  if (typeof b.dailyBudget === "number" && b.dailyBudget >= 0 && b.dailyBudget <= 50_000) patch.daily_budget_inr = Math.round(b.dailyBudget);
  // From this moment, people who pay for the AI Recruiter call get an AI call. Earlier payers keep the person they were promised.
  if (typeof b.paidAi === "boolean") patch.paid_ai_from = b.paidAi ? new Date().toISOString() : null;
  if (Object.keys(patch).length === 2) return NextResponse.json({ error: "Nothing to change" }, { status: 400 });
  const { error } = await who.admin.from("voice_settings").update(patch).eq("id", true);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
