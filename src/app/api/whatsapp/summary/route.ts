import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminDb } from "@/lib/pro-sessions/core";
import { loadWaiting } from "@/lib/waiting-queue";

let last: { at: number; n: number } | null = null;

// How many WhatsApp conversations need a reply now. Feeds the badge on the
// WhatsApp tab. Staff only (the table's own access rule decides what is visible).
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ needsReply: 0 }, { status: 401 });

  // The same "reply now" rule as the WhatsApp page and Today, so the number on the menu is the number you find inside.
  // Working out the queue reads several tables, and every open tab asks, so one answer serves everyone for a minute.
  if (last && Date.now() - last.at < 60_000) return NextResponse.json({ needsReply: last.n });
  const admin = adminDb();
  const waiting = admin ? await loadWaiting(admin).catch(() => null) : null;
  if (waiting) last = { at: Date.now(), n: waiting.length };
  return NextResponse.json({ needsReply: waiting?.length ?? 0 });
}
