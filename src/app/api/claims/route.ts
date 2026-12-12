import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { loadClaimInfo, staffNames, emptyClaimInfo } from "@/lib/claims";
import { autoClaim, liveRoles, makeClaim } from "@/lib/claim-actions";

// "I'll reach out" on a person for a role, and letting go of it. Nothing is sent to anyone.
const uuid = /^[0-9a-f-]{36}$/i;

async function signedIn() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

// Where one person stands: their live roles, who holds each, and who last got in touch.
export async function GET(req: NextRequest) {
  const { supabase, user } = await signedIn();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const candidateId = req.nextUrl.searchParams.get("candidateId") ?? "";
  if (!uuid.test(candidateId)) return NextResponse.json({ error: "Missing person" }, { status: 400 });
  const [roles, info, me] = await Promise.all([
    liveRoles(supabase, candidateId),
    loadClaimInfo(supabase, [candidateId], user.id, await staffNames(supabase)),
    supabase.from("profiles").select("role").eq("id", user.id).single(),
  ]);
  return NextResponse.json({ roles, info: info[candidateId] ?? emptyClaimInfo(), isAdmin: me.data?.role === "admin" });
}

export async function POST(req: NextRequest) {
  const { supabase, user } = await signedIn();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const b = (await req.json().catch(() => null)) as { candidateId?: string; mandateId?: string; action?: string } | null;
  if (!b?.candidateId || !uuid.test(b.candidateId) || (b.mandateId && !uuid.test(b.mandateId))) return NextResponse.json({ error: "Missing person or role" }, { status: 400 });

  // The recruiter opened WhatsApp, the dialler or their email for this person.
  if (b.action === "intent") {
    await autoClaim(supabase, user.id, b.candidateId, b.mandateId);
    return NextResponse.json({ ok: true });
  }
  if (!b.mandateId) return NextResponse.json({ error: "Missing role" }, { status: 400 });

  if (b.action === "release") {
    const { error } = await supabase.from("candidate_claims").update({ released_at: new Date().toISOString(), release_reason: "released" }).eq("candidate_id", b.candidateId).eq("mandate_id", b.mandateId).eq("claimed_by", user.id).is("released_at", null);
    if (error) return NextResponse.json({ error: "Could not let go of this person" }, { status: 400 });
    return NextResponse.json({ ok: true });
  }
  if (b.action !== "claim" && b.action !== "takeover") return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  const res = await makeClaim(supabase, user.id, b.candidateId, b.mandateId, b.action === "takeover");
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json({ ok: true });
}
