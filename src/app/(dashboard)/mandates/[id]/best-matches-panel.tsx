import { after } from "next/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { ROLE_SCORE_VERSION, scoreLinksByRoleCard } from "@/lib/role-score";
import RoleCardAuto from "./role-card-auto";
import RoleTypeGate from "./role-type-gate";
import RoleCardEditor from "./role-card-editor";
import RankedGroups from "./ranked-groups";
import AlsoTypesBar from "./also-types-bar";
import ReferralAskPanel from "../../candidates/referrals/referral-ask-panel";
import type { RoleCard } from "@/lib/role-card";
import { notAFitLabel, STRENGTH_FLAGS } from "@/lib/not-a-fit-reasons";
import { clustersFor, familyMap, rankCandidates, type MatchRow } from "@/lib/role-match";
import { applyRoleInterest, interestForRole } from "@/lib/role-interest";
import { applyCallMemory, loadCallMemory } from "@/lib/call-memory";
import { loadClaimInfo, staffNames, type ClaimInfo } from "@/lib/claims";
import { loadPaidCalls } from "@/lib/paid-calls";
import type { RowClaims } from "@/components/claims/claim-chips";
import { keptMatchPool } from "@/lib/match-pool";
import { fitVerdict, spokenIds } from "@/lib/fit-verdict";

// The best people in the whole database for this role, found and ranked automatically: write the role card from the
// mandate, then rank everyone against it, in three groups with the reasons shown.
export default async function BestMatchesPanel({ mandateId }: { mandateId: string }) {
  const supabase = await createClient();
  // The mandate must say what kind of role this is and at what level. Nothing here guesses it.
  const { data: mandateRow } = await supabase.from("mandates").select("role_title, role_cluster, seniority_band, also_clusters, short_code, status, is_archived, listing_kind").eq("id", mandateId).maybeSingle();
  if (!mandateRow?.role_cluster || !mandateRow?.seniority_band) {
    return <RoleTypeGate mandateId={mandateId} roleTitle={mandateRow?.role_title ?? null} cluster={mandateRow?.role_cluster ?? null} level={mandateRow?.seniority_band ?? null} />;
  }
  const { data: cardRow } = await supabase.from("mandate_role_cards").select("card, confirmed").eq("mandate_id", mandateId).maybeSingle();
  if (!cardRow) return <RoleCardAuto mandateId={mandateId} />;
  const card = cardRow.card as RoleCard;
  const also = ((mandateRow.also_clusters as string[] | null) ?? []).filter((c) => c !== mandateRow.role_cluster);

  const [{ data: clusterRows }, { data: worldRows }, { data: edgeRows }, { data: linkRows }, { data: dismissedRows }, { data: outreachRows }, roleInterest, callMemory] = await Promise.all([
    supabase.from("role_clusters").select("slug, name").order("sort_order"),
    supabase.from("selling_worlds").select("slug, name, family").order("sort_order"),
    supabase.from("selling_world_edges").select("a, b, weight"),
    supabase.from("candidate_mandate_links").select("candidate_id, match_source, match_score_breakdown, matched_at").eq("mandate_id", mandateId),
    supabase.from("match_dismissals").select("candidate_id").eq("mandate_id", mandateId),
    supabase.from("mandate_outreach").select("candidate_id, status, sent_at").eq("mandate_id", mandateId),
    interestForRole(supabase, mandateId),
    loadCallMemory(supabase),
  ]);
  const clusters = (clusterRows ?? []) as { slug: string; name: string }[];
  const worlds = (worldRows ?? []) as { slug: string; name: string; family: string | null }[];
  const families = familyMap(worlds);
  const edges = new Map<string, Map<string, number>>();
  for (const e of (edgeRows ?? []) as { a: string; b: string; weight: number }[]) {
    (edges.get(e.a) ?? edges.set(e.a, new Map()).get(e.a)!).set(e.b, Number(e.weight));
    (edges.get(e.b) ?? edges.set(e.b, new Map()).get(e.b)!).set(e.a, Number(e.weight));
  }

  // Worlds worth fetching: the ideal ones, the accepted ones, and anything close to an ideal one.
  const want = new Set<string>([...card.exact_worlds, ...card.adjacent_worlds.map((a) => a.slug)]);
  for (const ex of card.exact_worlds) for (const [w, v] of edges.get(ex) ?? []) if (v >= 0.5) want.add(w);
  // Everything in the same family as an ideal world is the same space (all the software worlds, say).
  for (const ex of card.exact_worlds) { const f = families.get(ex); if (f) for (const [slug, fm] of families) if (fm === f) want.add(slug); }

  const {
    data: { user: viewer },
  } = await supabase.auth.getUser();
  const { data: rows } = await keptMatchPool(viewer?.id, supabase, clustersFor(card, also), Array.from(want));
  const links = (linkRows ?? []) as { candidate_id: string; match_source: string | null; match_score_breakdown: { ver?: number } | null; matched_at: string | null }[];
  const inPipeline = new Set(links.map((l) => l.candidate_id));
  // A read is a snapshot. When the person's profile changed, or they were called, after it was made, it is made again.
  const linkIds = links.map((l) => l.candidate_id);
  const [{ data: changedRows }, { data: callAfterRows }, { data: tagRows }, { data: sellRows }] = linkIds.length
    ? await Promise.all([
        supabase.from("candidates").select("id, updated_at").in("id", linkIds),
        supabase.from("call_log").select("candidate_id, created_at").in("candidate_id", linkIds).order("created_at", { ascending: false }),
        supabase.from("candidate_role_tags").select("candidate_id, updated_at").in("candidate_id", linkIds),
        supabase.from("candidate_selling_profiles").select("candidate_id, generated_at").in("candidate_id", linkIds),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }];
  const lastChange = new Map<string, number>();
  for (const r of (changedRows ?? []) as { id: string; updated_at: string | null }[]) if (r.updated_at) lastChange.set(r.id, new Date(r.updated_at).getTime());
  for (const r of (callAfterRows ?? []) as { candidate_id: string; created_at: string }[]) lastChange.set(r.candidate_id, Math.max(lastChange.get(r.candidate_id) ?? 0, new Date(r.created_at).getTime()));
  // Role types and "what they sell" are worked out after the first read, so they make it stale too.
  const learned = [
    ...((tagRows ?? []) as { candidate_id: string; updated_at: string | null }[]).map((r) => [r.candidate_id, r.updated_at] as const),
    ...((sellRows ?? []) as { candidate_id: string; generated_at: string | null }[]).map((r) => [r.candidate_id, r.generated_at] as const),
  ];
  for (const [id, at] of learned) if (at) lastChange.set(id, Math.max(lastChange.get(id) ?? 0, new Date(at).getTime()));
  const stale = (l: (typeof links)[number]) => !!l.matched_at && (lastChange.get(l.candidate_id) ?? 0) > new Date(l.matched_at).getTime() + 60_000;
  // People already on the pipeline (applicants included) get scored by this same ranking in the background.
  const toScore = links.filter((l) => l.match_source !== "role_card" || l.match_score_breakdown?.ver !== ROLE_SCORE_VERSION || stale(l)).map((l) => l.candidate_id);
  if (toScore.length > 0) {
    after(async () => {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (!url || !key) return;
      await scoreLinksByRoleCard(createServiceClient(url, key, { auth: { persistSession: false } }), mandateId, toScore).catch(() => {});
    });
  }
  const dismissed = new Set(((dismissedRows ?? []) as { candidate_id: string }[]).map((d) => d.candidate_id));
  const pool = ((rows ?? []) as MatchRow[]).filter((r) => !inPipeline.has(r.candidate_id) && !dismissed.has(r.candidate_id));
  const nameOf = new Map(worlds.map((w) => [w.slug, w.name]));
  // What recruiters have already learned about a person (no quota, lead generation only, not SaaS...) lowers them here too.
  // Asked in batches: one address listing thousands of people is too long to send.
  const flagRows: { candidate_id: string; flag: string }[] = [];
  for (let i = 0; i < pool.length; i += 300) {
    const { data } = await supabase.from("candidate_sales_flags").select("candidate_id, flag").in("candidate_id", pool.slice(i, i + 300).map((r) => r.candidate_id));
    flagRows.push(...((data ?? []) as { candidate_id: string; flag: string }[]));
  }
  const flagsOf = new Map<string, string[]>();
  for (const f of flagRows) (flagsOf.get(f.candidate_id) ?? flagsOf.set(f.candidate_id, []).get(f.candidate_id)!).push(f.flag);
  // What people told us on earlier calls: lifts those who want this kind of role, flags those who said they would not accept it.
  const roleText = [mandateRow.role_title, ...card.cities, clusters.find((c) => c.slug === mandateRow.role_cluster)?.name, ...card.exact_worlds.map((w) => nameOf.get(w) ?? w)].filter(Boolean).join(" ");
  const ranked = applyCallMemory(applyRoleInterest(rankCandidates(card, pool, edges, (s) => nameOf.get(s) ?? s, { also, families }), roleInterest), callMemory, roleText)
    .map((r) => {
      const all = flagsOf.get(r.row.candidate_id);
      if (!all?.length) return r;
      const good = all.filter((f) => STRENGTH_FLAGS.includes(f));
      const bad = all.filter((f) => !STRENGTH_FLAGS.includes(f));
      return {
        ...r,
        score: Math.max(0, Math.min(100, r.score - 10 * Math.min(2, bad.length) + 5 * Math.min(2, good.length))),
        bucket: bad.length > 0 && r.bucket === "perfect" ? ("close" as const) : r.bucket,
        matched: [...good.map((f) => `Marked earlier: ${notAFitLabel(f).toLowerCase()}`), ...r.matched],
        gaps: [...bad.map((f) => `Marked earlier: ${notAFitLabel(f).toLowerCase()}`), ...r.gaps],
      };
    })
    .sort((a, b) => b.score - a.score);
  // The best 120 overall, plus everyone already in the role's own city however far down they rank: a city-bound role
  // must never hide the local people behind better-scoring candidates from elsewhere.
  const top = ranked.slice(0, 120);
  const seen = new Set(top.map((r) => r.row.candidate_id));
  const local = card.cities.length > 0 && !card.remote ? ranked.filter((r) => !seen.has(r.row.candidate_id) && r.metro && card.cities.includes(r.metro)).slice(0, 150) : [];
  const shownRanked = [...top, ...local];
  const memoryShown = Object.fromEntries(shownRanked.flatMap((r) => { const m = callMemory.get(r.row.candidate_id); return m ? [[r.row.candidate_id, { at: m.at, summary: m.summary, wants: m.wants, dealbreakers: m.dealbreakers }]] : []; }));

  // Facts shown on the right-hand card of each match: stability, voice notes, and whether anyone has called them.
  const shownIds = shownRanked.map((r) => r.row.candidate_id);
  const spoken = await spokenIds(supabase);
  const fits = Object.fromEntries(shownRanked.map((r) => [r.row.candidate_id, fitVerdict(r, spoken.has(r.row.candidate_id))]));
  const claimInfo = await loadClaimInfo(supabase, shownIds, viewer?.id, await staffNames(supabase)).catch((): Record<string, ClaimInfo> => ({}));
  const paid = await loadPaidCalls(supabase, shownIds);
  const claims: Record<string, RowClaims> = {};
  for (const [id, info] of Object.entries(claimInfo)) if (info.claims.length || info.unreachable) claims[id] = { claims: info.claims, unreachable: info.unreachable };
  const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
  const parts = await Promise.all(chunk(shownIds, 60).map((ids) => Promise.all([
    supabase.from("candidates").select("id, stability_score").in("id", ids),
    supabase.from("application_voice_notes").select("candidate_id").in("candidate_id", ids),
    supabase.from("whatsapp_messages").select("candidate_id").in("candidate_id", ids).eq("direction", "inbound").eq("raw_payload->>type", "audio"),
    supabase.from("call_log").select("candidate_id, outcome, created_at").in("candidate_id", ids).order("created_at", { ascending: false }),
  ])));
  // Where this person has been before: other roles, and how those ended. A pass for "Pune only" tells you nothing about a
  // remote role, so the reason is shown rather than hidden.
  const history: Record<string, string[]> = {};
  const histParts = await Promise.all(chunk(shownIds, 60).map((ids) => supabase.from("candidate_mandate_links").select("candidate_id, stage, rejection_reason, client_pass_reason, mandates(role_title, client_name)").in("candidate_id", ids).neq("mandate_id", mandateId)));
  for (const part of histParts) {
    for (const h of (part.data ?? []) as unknown as { candidate_id: string; stage: string; rejection_reason: string | null; client_pass_reason: string | null; mandates: { role_title: string | null; client_name: string | null } | null }[]) {
      const where = [h.mandates?.client_name, h.mandates?.role_title].filter(Boolean).join(" ");
      if (!where) continue;
      const what = h.client_pass_reason ? `client passed (${h.client_pass_reason.replace(/_/g, " ")})` : h.stage === "rejected" ? `rejected${h.rejection_reason ? ` (${h.rejection_reason})` : ""}` : h.stage === "placed" ? "placed" : h.stage.replace(/_/g, " ");
      const list = (history[h.candidate_id] ??= []);
      if (list.length < 2) list.push(`${where}: ${what}`);
    }
  }
  const extra: Record<string, { stability: number | null; voice: boolean; call: { outcome: string | null; at: string } | null }> = {};
  const ex = (id: string) => (extra[id] ??= { stability: null, voice: false, call: null });
  for (const [st, vo, wa, ca] of parts) {
    for (const r of (st.data ?? []) as { id: string; stability_score: number | null }[]) ex(r.id).stability = r.stability_score != null ? Math.round(Number(r.stability_score)) : null;
    for (const r of [...((vo.data ?? []) as { candidate_id: string }[]), ...((wa.data ?? []) as { candidate_id: string }[])]) ex(r.candidate_id).voice = true;
    for (const r of (ca.data ?? []) as { candidate_id: string; outcome: string | null; created_at: string }[]) if (!ex(r.candidate_id).call) ex(r.candidate_id).call = { outcome: r.outcome, at: r.created_at };
  }

  return (
    <div className="space-y-4">
      <RankedGroups mandateId={mandateId} roleTitle={mandateRow.role_title} roleCluster={mandateRow.role_cluster} cities={card.cities} ranked={shownRanked} fits={fits} memory={memoryShown} extra={extra} history={history} claims={claims} paid={paid} reached={Object.fromEntries(((outreachRows ?? []) as { candidate_id: string; status: string; sent_at: string }[]).map((o) => [o.candidate_id, { status: o.status, at: o.sent_at }]))} />
      <details className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
        <summary className="cursor-pointer text-[14px] font-semibold text-slate-700 dark:text-slate-200">Change what we look for <span className="font-normal text-slate-400">(role type, cities, pay, other roles that also count)</span></summary>
        <div className="mt-3 space-y-4">
          <RoleCardEditor key={JSON.stringify(card)} mandateId={mandateId} card={card} confirmed={!!cardRow.confirmed} clusters={clusters} worlds={worlds} />
          <AlsoTypesBar mandateId={mandateId} main={mandateRow.role_cluster} initial={also} />
        </div>
      </details>
      {mandateRow.status === "open" && !mandateRow.is_archived && mandateRow.listing_kind !== "pipeline" && mandateRow.short_code && (
        <details className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <summary className="cursor-pointer text-[14px] font-semibold text-slate-700 dark:text-slate-200">Ask people for referrals <span className="font-normal text-slate-400">(optional)</span></summary>
          <div className="mt-3">
            <ReferralAskPanel
              endpoint={`/api/mandates/${mandateId}/referral-ask`}
              heading="Ask for referrals for this role"
              blurb="People most likely to know a fit: the same kind of job, the same city, people we placed, and people rated top or strong. They see this role and refer someone; the referral is saved against it. Nobody is asked twice about the same role."
              templateKey="referralRole"
            />
          </div>
        </details>
      )}
      <p className="text-[13px] text-slate-400">
        Ranked from {pool.length} people in your database whose job or world is close to this role. Anyone already in this pipeline, marked not a fit, or who said no to this role on a call is left out. People who said yes on a call are lifted and say so.
      </p>
    </div>
  );
}
