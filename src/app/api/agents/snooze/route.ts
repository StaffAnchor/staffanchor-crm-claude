import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Hide one Chaser item for a few days. It comes back if it is still true after that.
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { key?: unknown; days?: unknown };
  const key = typeof b.key === "string" ? b.key.slice(0, 80) : "";
  const days = typeof b.days === "number" && b.days >= 1 && b.days <= 30 ? Math.floor(b.days) : 2;
  if (!/^(callback|missed|nocall|client|voice):[0-9a-f-]{36}$/i.test(key)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const { error } = await supabase.from("agent_snoozes").upsert({ key, user_id: user.id, until: new Date(Date.now() + days * 86_400_000).toISOString() }, { onConflict: "key,user_id" });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
