import { NextRequest, NextResponse } from "next/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { withHeartbeat } from "@/lib/cron-heartbeat";
import { runVoiceDispatch } from "@/lib/voice/dispatch";

// Every few minutes through the day: places the voice-agent calls that are due, including callbacks people asked for at a
// set time. Outside the calling window, or with automatic calling off, it places nothing.
export const maxDuration = 60;

async function handler(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && req.headers.get("authorization") !== `Bearer ${cronSecret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY not configured" }, { status: 503 });
  const admin = createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey, { auth: { persistSession: false } });
  const r = await runVoiceDispatch(admin, req.nextUrl.origin);
  return NextResponse.json({ ok: true, ...r });
}

// It does not run overnight or on Sundays, so the health check expects a sign of life once a day, not every few minutes.
export const GET = withHeartbeat("voice-dispatch", 1500, handler);
