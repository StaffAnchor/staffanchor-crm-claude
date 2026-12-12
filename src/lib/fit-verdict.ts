import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchPaged } from "@/lib/fetch-all-rows";

// One set of fit words, decided one way, for the pipeline, the role's Matches, profiles and call lists.
export type FitVerdict = "Strong Fit" | "Fit with Reservations" | "Needs a call" | "Not a Fit";

export const FIT_VERDICTS: FitVerdict[] = ["Strong Fit", "Fit with Reservations", "Needs a call", "Not a Fit"];
export const FIT_WORDS: Record<FitVerdict, string> = {
  "Strong Fit": "Strong fit",
  "Fit with Reservations": "Fit with reservations",
  "Needs a call": "Needs a call",
  "Not a Fit": "Not a fit",
};

// Not a Fit needs a named reason (or two real gaps). Unknowns never count against anyone: they say "needs a call".
// Anyone already spoken to has had the unknowns put to them, so it takes more of them to still need a call.
export function fitVerdict(r: { bucket: "perfect" | "close" | "stretch"; knockouts: string[]; misses: number; unknown: string[] }, spoken: boolean): FitVerdict {
  if (r.knockouts.length > 0 || r.misses >= 2) return "Not a Fit";
  // Not knowing what job they do today is enough on its own, until someone has spoken to them.
  if (!spoken && r.unknown.includes("What they do is not clear yet")) return "Needs a call";
  if (r.unknown.length >= 3 || (r.unknown.length >= 2 && !spoken)) return "Needs a call";
  return r.bucket === "perfect" && r.unknown.length <= 1 ? "Strong Fit" : "Fit with Reservations";
}

// Everyone a recruiter has actually reached on a call.
export async function spokenIds(supabase: SupabaseClient): Promise<Set<string>> {
  const { data } = await fetchPaged<{ candidate_id: string }>((from, to) => supabase.from("call_log").select("candidate_id").eq("outcome", "reached").order("created_at").range(from, to));
  return new Set(data.map((c) => c.candidate_id));
}
