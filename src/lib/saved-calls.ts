import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The spoken calls this person saved in the last day, newest note per candidate. The role page uses it to show "Call saved
 * today" after a reload, and /api/calls/log accepts "add to that call" for exactly the same window (same person, 24 hours).
 */
export async function savedCallNotes(supabase: SupabaseClient, userId: string | null | undefined, candidateIds: string[]): Promise<Record<string, string>> {
  if (!userId || candidateIds.length === 0) return {};
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  try {
    const { data } = await supabase
      .from("call_log")
      .select("candidate_id, note, created_at")
      .eq("caller_id", userId)
      .eq("outcome", "reached")
      .gte("created_at", since)
      .in("candidate_id", candidateIds.slice(0, 500))
      .order("created_at", { ascending: false })
      .limit(500);
    const out: Record<string, string> = {};
    for (const r of (data ?? []) as { candidate_id: string; note: string | null }[]) {
      if (!(r.candidate_id in out)) out[r.candidate_id] = r.note?.trim() || "Saved earlier today.";
    }
    return out;
  } catch (e) {
    console.error("Saved calls lookup failed", e);
    return {};
  }
}
