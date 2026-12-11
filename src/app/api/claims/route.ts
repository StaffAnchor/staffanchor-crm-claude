import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// "I'll reach out" on a person for a role, and letting go of it. Nothing is sent to anyone.
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const b = (await req.json().catch(() => null)) as { candidateId?: string; mandateId?: string; action?: string } | null;
  const uuid = /^[0-9a-f-]{36}$/i;
  if (!b?.candidateId || !b?.mandateId || !uuid.test(b.candidateId) || !uuid.test(b.mandateId)) return NextResponse.json({ error: "Missing person or role" }, { status: 400 });

  if (b.action === "release") {
    const { error } = await supabase.from("candidate_claims").update({ released_at: new Date().toISOString(), release_reason: "released" }).eq("candidate_id", b.candidateId).eq("mandate_id", b.mandateId).is("released_at", null);
    if (error) return NextResponse.json({ error: "Could not let go of this person" }, { status: 400 });
    return NextResponse.json({ ok: true });
  }
  if (b.action !== "claim") return NextResponse.json({ error: "Unknown action" }, { status: 400 });

  // A claim that already lapsed is closed first, so the person can be picked up again.
  const { data: existing } = await supabase.from("candidate_claims").select("id, claimed_by, claimed_at").eq("candidate_id", b.candidateId).eq("mandate_id", b.mandateId).is("released_at", null).maybeSingle();
  if (existing) {
    if (existing.claimed_by === user.id) return NextResponse.json({ ok: true, already: true });
    const stale = Date.now() - new Date(existing.claimed_at as string).getTime() > 3 * 86_400_000;
    if (!stale) return NextResponse.json({ error: "Someone else is already reaching out to this person on this role." }, { status: 409 });
    await supabase.from("candidate_claims").update({ released_at: new Date().toISOString(), release_reason: "taken_over" }).eq("id", existing.id as string);
  }
  const { error } = await supabase.from("candidate_claims").insert({ candidate_id: b.candidateId, mandate_id: b.mandateId, claimed_by: user.id });
  if (error) return NextResponse.json({ error: "Could not mark this person" }, { status: 400 });
  return NextResponse.json({ ok: true });
}
