import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchPaged } from "@/lib/fetch-all-rows";
import type { MatchRow } from "@/lib/role-match";

// Everyone who could fit a role. All of them: asking for a fixed 900 in no particular order meant a role with more
// eligible people than that ranked an arbitrary part of them.
export async function matchPool(supabase: SupabaseClient, clusters: string[], worlds: string[]): Promise<{ data: MatchRow[]; error: { message: string } | null }> {
  return fetchPaged<MatchRow>((from, to) => supabase.rpc("role_match_candidates", { p_clusters: clusters, p_worlds: worlds, p_limit: 20000 }).order("candidate_id").range(from, to));
}

// Reading the whole pool is the heaviest thing the database does, and it ran again each time a role's Matches were
// opened. The answer is kept for five minutes. It is kept per signed-in person, because what they may see decides it.
const kept = new Map<string, { at: number; value: ReturnType<typeof matchPool> }>();
const KEEP_MS = 5 * 60_000;
const KEEP_MAX = 12;

export function keptMatchPool(viewerId: string | undefined, supabase: SupabaseClient, clusters: string[], worlds: string[]): ReturnType<typeof matchPool> {
  if (!viewerId) return matchPool(supabase, clusters, worlds);
  const key = JSON.stringify([viewerId, [...clusters].sort(), [...worlds].sort()]);
  const hit = kept.get(key);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.value;
  const value = matchPool(supabase, clusters, worlds).then((res) => {
    if (res.error) kept.delete(key);
    return res;
  });
  value.catch(() => kept.delete(key));
  kept.delete(key);
  kept.set(key, { at: Date.now(), value });
  if (kept.size > KEEP_MAX) kept.delete(kept.keys().next().value!);
  return value;
}
