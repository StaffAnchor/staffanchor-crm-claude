import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchPaged } from "@/lib/fetch-all-rows";
import type { MatchRow } from "@/lib/role-match";

// Everyone who could fit a role. All of them: asking for a fixed 900 in no particular order meant a role with more
// eligible people than that ranked an arbitrary part of them.
export async function matchPool(supabase: SupabaseClient, clusters: string[], worlds: string[]): Promise<{ data: MatchRow[]; error: { message: string } | null }> {
  return fetchPaged<MatchRow>((from, to) => supabase.rpc("role_match_candidates", { p_clusters: clusters, p_worlds: worlds, p_limit: 20000 }).order("candidate_id").range(from, to));
}
