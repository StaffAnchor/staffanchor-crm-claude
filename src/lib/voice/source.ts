import type { SupabaseClient } from "@supabase/supabase-js";

// Did this person apply for the role, or did a recruiter bring them in? The AI recruiter opens a call differently:
// someone who applied is reminded of it, someone who was found on a portal is told where we found them and asked first
// whether they are open to a conversation at all.

export const SELF_SERVED = new Set(["quick_apply", "self_registration", "candidate_self_signup"]);

export type ContactInfo = { applied: boolean; foundVia: string };
export type AppliedLink = { added_by: string | null; match_source: string | null; call_paid_at: string | null; created_by: string | null };

/** Applied = they came in through the job link or form and no recruiter put them there (the same rule as the pipeline's source chip). */
export function appliedRule(l: AppliedLink, answeredForm: boolean): boolean {
  return !l.added_by && (answeredForm || !!l.call_paid_at || (!!l.created_by && SELF_SERVED.has(l.created_by) && l.match_source !== "pipeline_backfill"));
}

/** Said to a person who did not apply: "I found your profile ___". Only places we can honestly name. */
export function foundViaPhrase(createdBy: string | null): string {
  switch (createdBy) {
    case "browser_extension":
    case "linkedin_sourced":
      return "on LinkedIn";
    case "naukri_export":
      return "on Naukri";
    case "whatsapp":
      return "from your earlier WhatsApp chat with us";
    case "bulk_import":
      return "in our candidate records";
    default:
      return "on a job portal";
  }
}

const NONE = "00000000-0000-0000-0000-000000000000";

/** For each person in this role: did they apply, and where would we say we found them. */
export async function loadContactInfo(admin: SupabaseClient, mandateId: string, candidateIds: string[]): Promise<Map<string, ContactInfo>> {
  const out = new Map<string, ContactInfo>();
  if (!candidateIds.length) return out;
  const [links, answers] = await Promise.all([
    admin.from("candidate_mandate_links").select("candidate_id, added_by, match_source, call_paid_at, candidates(created_by)").eq("mandate_id", mandateId).in("candidate_id", candidateIds),
    admin.from("mandate_application_answers").select("candidate_id").eq("mandate_id", mandateId).in("candidate_id", candidateIds.length ? candidateIds : [NONE]),
  ]);
  const answered = new Set(((answers.data ?? []) as { candidate_id: string }[]).map((a) => a.candidate_id));
  type Row = { candidate_id: string; added_by: string | null; match_source: string | null; call_paid_at: string | null; candidates: { created_by: string | null } | { created_by: string | null }[] | null };
  for (const l of (links.data ?? []) as unknown as Row[]) {
    const c = Array.isArray(l.candidates) ? l.candidates[0] : l.candidates;
    const createdBy = c?.created_by ?? null;
    out.set(l.candidate_id, { applied: appliedRule({ added_by: l.added_by, match_source: l.match_source, call_paid_at: l.call_paid_at, created_by: createdBy }, answered.has(l.candidate_id)), foundVia: foundViaPhrase(createdBy) });
  }
  // A person who is not on the role at all did not apply for it.
  for (const id of candidateIds) if (!out.has(id)) out.set(id, { applied: false, foundVia: "on a job portal" });
  return out;
}
