import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { loadClaimInfo, staffNames } from "./claims";
import { roleIsLive } from "./claim-rules";

// Server only. Making and taking over claims.
type LiveRole = { mandateId: string; role: string };

export async function liveRoles(supabase: SupabaseClient, candidateId: string): Promise<LiveRole[]> {
  const { data } = await supabase.from("candidate_mandate_links").select("mandate_id, stage, mandates(role_title, client_name, status)").eq("candidate_id", candidateId);
  return ((data ?? []) as unknown as { mandate_id: string; stage: string; mandates: { role_title: string; client_name: string; status: string } | null }[])
    .filter((l) => roleIsLive(l.mandates?.status, l.stage))
    .map((l) => ({ mandateId: l.mandate_id, role: `${l.mandates!.role_title} (${l.mandates!.client_name})` }));
}

export type ClaimResult = { ok: true } | { ok: false; status: number; error: string };

// Claims one person on one role for the signed-in recruiter. A leftover claim that no longer stands is closed first,
// with the service key, because a recruiter may not edit a teammate's row directly.
export async function makeClaim(supabase: SupabaseClient, userId: string, candidateId: string, mandateId: string, takeOver = false): Promise<ClaimResult> {
  if (!(await liveRoles(supabase, candidateId)).some((r) => r.mandateId === mandateId)) return { ok: false, status: 409, error: "This person is not active on that role any more." };
  const info = (await loadClaimInfo(supabase, [candidateId], userId, await staffNames(supabase)))[candidateId];
  const standing = info?.claims.find((c) => c.mandateId === mandateId);
  if (standing?.mine) return { ok: true };
  if (standing) {
    const { data: me } = await supabase.from("profiles").select("role").eq("id", userId).single();
    if (!takeOver || me?.role !== "admin") return { ok: false, status: 409, error: `${standing.byName} is already reaching out to this person on this role.` };
  }
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const writer = key ? createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key) : supabase;
  await writer.from("candidate_claims").update({ released_at: new Date().toISOString(), release_reason: standing ? "taken_over" : "lapsed" }).eq("candidate_id", candidateId).eq("mandate_id", mandateId).is("released_at", null);
  // The insert runs as the recruiter, so the database still only lets them claim for themselves.
  const { error } = await supabase.from("candidate_claims").insert({ candidate_id: candidateId, mandate_id: mandateId, claimed_by: userId });
  if (error) return { ok: false, status: 400, error: "Could not mark this person. Someone may have just taken them." };
  return { ok: true };
}

// Called when a recruiter contacts someone one-to-one. Claims them only when it is clear which role it is about (the
// role given, or the only one they are live on) and no teammate already holds them. Never gets in the way of the contact.
export async function autoClaim(supabase: SupabaseClient, userId: string, candidateId: string, mandateId?: string | null): Promise<void> {
  try {
    const roles = await liveRoles(supabase, candidateId);
    const target = roles.find((r) => r.mandateId === mandateId) ?? (roles.length === 1 ? roles[0] : null);
    if (!target) return;
    const info = (await loadClaimInfo(supabase, [candidateId], userId, () => ""))[candidateId];
    if (info?.claims.some((c) => !c.mine || c.mandateId === target.mandateId)) return;
    await makeClaim(supabase, userId, candidateId, target.mandateId);
  } catch (err) {
    console.warn("autoClaim failed", err);
  }
}
