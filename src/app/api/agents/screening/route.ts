import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Mark a screening brief done (the recruiter acted on it) or dismissed (not useful). Nothing else changes.
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { id?: unknown; status?: unknown };
  if (typeof b.id !== "string" || !/^[0-9a-f-]{36}$/i.test(b.id) || (b.status !== "done" && b.status !== "dismissed")) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const { error } = await supabase.from("agent_screenings").update({ status: b.status, decided_at: new Date().toISOString(), decided_by: user.id }).eq("id", b.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
