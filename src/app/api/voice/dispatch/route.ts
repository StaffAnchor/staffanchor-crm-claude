import { NextResponse } from "next/server";
import { createClient as createAdmin } from "@supabase/supabase-js";
import { requireVoiceStaff } from "@/lib/voice/auth";
import { runVoiceDispatch } from "@/lib/voice/dispatch";

export const runtime = "nodejs";
export const maxDuration = 60;

// Places the calls that are due, once, right now. The scheduler does the same every few minutes (see /api/cron/voice); this
// is for a person pressing "run now", or for the CRON_SECRET. It obeys the same switch, window and budget.
export async function POST(req: Request) {
  const cron = process.env.CRON_SECRET;
  const viaCron = !!cron && req.headers.get("authorization") === `Bearer ${cron}`;
  let admin;
  if (viaCron) {
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!key) return NextResponse.json({ error: "Not configured" }, { status: 503 });
    admin = createAdmin(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false } });
  } else {
    const who = await requireVoiceStaff();
    if (who instanceof NextResponse) return who;
    admin = who.admin;
  }
  const r = await runVoiceDispatch(admin, new URL(req.url).origin);
  return NextResponse.json({ ok: true, ...r });
}
