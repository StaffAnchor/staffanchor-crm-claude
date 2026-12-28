import { NextRequest, NextResponse } from "next/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { withHeartbeat } from "@/lib/cron-heartbeat";
import { runScreener } from "@/lib/agents/screener";

// Every morning the Screener reads the applicants who came in and have not been spoken to. The Chaser needs no job: it is
// worked out live when the Agents page opens.
export const maxDuration = 120;

async function handler(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && req.headers.get("authorization") !== `Bearer ${cronSecret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY not configured" }, { status: 503 });
  const admin = createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey, { auth: { persistSession: false } });
  const result = await runScreener(admin, { limit: 30, aiLimit: 12 });
  return NextResponse.json({ ok: true, ...result });
}

export const GET = withHeartbeat("agents-screener", 1440, handler);
