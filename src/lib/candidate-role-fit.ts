import type { SupabaseClient } from "@supabase/supabase-js";
import type { RoleCard } from "@/lib/role-card";
import { familyMap, rankCandidates, type MatchRow } from "@/lib/role-match";
import { FIT_VERDICTS, fitVerdict, type FitVerdict } from "@/lib/fit-verdict";

export type RoleFit = { mandateId: string; roleTitle: string; clientName: string | null; bucket: "perfect" | "close" | "stretch"; verdict: FitVerdict; score: number; why: string };

// The open roles one person fits best, by the same structured ranking the role's Matches use, so a profile never says
// "no match" just because the slower AI check has not reached them. Only roles with a role type, level and role card
// can be ranked; people already in a role's pipeline are left out.
export async function bestRoleFits(admin: SupabaseClient, candidateId: string, limit = 3): Promise<RoleFit[]> {
  const [{ data: mandates }, { data: links }, { data: cards }, { data: worldRows }, { data: edgeRows }, { data: rows }, { data: interestRows }] = await Promise.all([
    admin.from("mandates").select("id, role_title, client_name, also_clusters").eq("status", "open").not("role_cluster", "is", null).not("seniority_band", "is", null),
    admin.from("candidate_mandate_links").select("mandate_id").eq("candidate_id", candidateId),
    admin.from("mandate_role_cards").select("mandate_id, card"),
    admin.from("selling_worlds").select("slug, name, family"),
    admin.from("selling_world_edges").select("a, b, weight"),
    admin.rpc("role_match_rows", { p_ids: [candidateId] }),
    admin.from("candidate_role_interest").select("mandate_id, interest, reason").eq("candidate_id", candidateId),
  ]);
  const said = new Map(((interestRows ?? []) as { mandate_id: string; interest: string; reason: string | null }[]).map((r) => [r.mandate_id, r]));
  const row = ((rows ?? []) as MatchRow[])[0];
  if (!row) return [];
  const edges = new Map<string, Map<string, number>>();
  for (const e of (edgeRows ?? []) as { a: string; b: string; weight: number }[]) {
    (edges.get(e.a) ?? edges.set(e.a, new Map()).get(e.a)!).set(e.b, Number(e.weight));
    (edges.get(e.b) ?? edges.set(e.b, new Map()).get(e.b)!).set(e.a, Number(e.weight));
  }
  const nameOf = new Map(((worldRows ?? []) as { slug: string; name: string }[]).map((w) => [w.slug, w.name]));
  const cardOf = new Map(((cards ?? []) as { mandate_id: string; card: RoleCard }[]).map((c) => [c.mandate_id, c.card]));
  const inPipeline = new Set(((links ?? []) as { mandate_id: string }[]).map((l) => l.mandate_id));

  const spoken = await admin.from("call_log").select("candidate_id").eq("candidate_id", candidateId).eq("outcome", "reached").limit(1);
  const hasSpoken = (spoken.data ?? []).length > 0;

  const out: RoleFit[] = [];
  for (const m of (mandates ?? []) as { id: string; role_title: string; client_name: string | null; also_clusters: string[] | null }[]) {
    const card = cardOf.get(m.id);
    // A role they said no to on a call is not offered again.
    if (!card || inPipeline.has(m.id) || said.get(m.id)?.interest === "not_interested") continue;
    const r = rankCandidates(card, [row], edges, (s) => nameOf.get(s) ?? s, { keepAll: true, also: m.also_clusters ?? [], families: familyMap((worldRows ?? []) as { slug: string; family: string | null }[]) })[0];
    const yes = said.get(m.id)?.interest === "interested";
    if (!r) continue;
    // Not a fit is not offered as a fit, unless they asked for the role.
    const verdict = fitVerdict(r, hasSpoken);
    if (verdict === "Not a Fit" && !yes) continue;
    out.push({ mandateId: m.id, roleTitle: m.role_title, clientName: m.client_name, bucket: r.bucket, verdict, score: Math.round(r.score) + (yes ? 15 : 0), why: yes ? `said yes on a call${said.get(m.id)?.reason ? `: ${said.get(m.id)?.reason}` : ""}` : r.matched[0] ?? r.gaps[0] ?? "" });
  }
    // Roles they said yes to on a call come first, then the best fits.
  const yesFirst = (id: string) => (said.get(id)?.interest === "interested" ? 0 : 1);
  return out.sort((a, b) => yesFirst(a.mandateId) - yesFirst(b.mandateId) || FIT_VERDICTS.indexOf(a.verdict) - FIT_VERDICTS.indexOf(b.verdict) || b.score - a.score).slice(0, limit);
}
