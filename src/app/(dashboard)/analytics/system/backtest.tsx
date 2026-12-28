import { createClient as createServiceClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import type { RoleCard } from "@/lib/role-card";
import { familyMap, rankCandidates, type MatchRow } from "@/lib/role-match";

export const dynamic = "force-dynamic";

// A backtest of the matching rules. For every person a client has already answered on (liked or passed), the CURRENT
// rules are run again against the role as it is now, and the result is compared with what the client actually did.
// This is how a change to the rules is checked before it goes live: if the numbers here get worse, the change is worse.
// Honest limits: it uses today's profile and call data (some of which arrived after the client answered), and the
// numbers are small, so a pattern matters more than any single case.

type Link = { mandate_id: string; candidate_id: string; stage: string | null; client_feedback: string | null; client_pass_reason: string | null };
type Scored = { mandate_id: string; role: string; client: string; name: string; score: number; group: "Perfect" | "Close" | "Stretch" | "Ruled out"; knockouts: string[]; liked: boolean; passReason: string | null };

const WON = new Set(["client_interview", "client_shortlisted", "offer", "placed"]);
const liked = (l: Link) => l.client_feedback === "interested" || WON.has(l.stage ?? "");
const passed = (l: Link) => l.client_feedback === "not_interested" || l.stage === "pulled_back";
const GROUPS = ["Perfect", "Close", "Stretch", "Ruled out"] as const;
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "No answers");

function kindOfKnockout(k: string): string {
  if (/LPA/i.test(k)) return "Pay above budget";
  if (/will not relocate|not .*\/|In .*, not/i.test(k)) return "Different city, will not move";
  if (/years/i.test(k)) return "Too little experience";
  if (/abroad/i.test(k)) return "Based abroad";
  if (/communication/i.test(k)) return "Weak communication";
  if (/different job/i.test(k)) return "Does a different job";
  return "Other";
}

export default async function BacktestSection() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = user ? await supabase.from("profiles").select("role").eq("id", user.id).single() : { data: null };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!me || !["admin", "recruiter"].includes(me.role) || !url || !key) return <p className="text-[14px] text-slate-500">This view is for admins and recruiters.</p>;
  const admin = createServiceClient(url, key, { auth: { persistSession: false } });

  const { data: linkData } = await admin
    .from("candidate_mandate_links")
    .select("mandate_id, candidate_id, stage, client_feedback, client_pass_reason")
    .or("client_feedback.not.is.null,stage.in.(client_interview,client_shortlisted,offer,placed,pulled_back)")
    .limit(5000);
  const decided = ((linkData ?? []) as Link[]).filter((l) => liked(l) || passed(l));
  const byMandate = new Map<string, Link[]>();
  for (const l of decided) byMandate.set(l.mandate_id, [...(byMandate.get(l.mandate_id) ?? []), l]);

  const [{ data: worldRows }, { data: edgeRows }, { data: mandateRows }, { data: cardRows }] = await Promise.all([
    admin.from("selling_worlds").select("slug, name, family"),
    admin.from("selling_world_edges").select("a, b, weight"),
    admin.from("mandates").select("id, role_title, client_name, role_cluster, seniority_band, also_clusters").in("id", Array.from(byMandate.keys())),
    admin.from("mandate_role_cards").select("mandate_id, card").in("mandate_id", Array.from(byMandate.keys())),
  ]);
  const edges = new Map<string, Map<string, number>>();
  for (const e of (edgeRows ?? []) as { a: string; b: string; weight: number }[]) {
    (edges.get(e.a) ?? edges.set(e.a, new Map()).get(e.a)!).set(e.b, Number(e.weight));
    (edges.get(e.b) ?? edges.set(e.b, new Map()).get(e.b)!).set(e.a, Number(e.weight));
  }
  const nameOf = new Map(((worldRows ?? []) as { slug: string; name: string }[]).map((w) => [w.slug, w.name]));
  const families = familyMap((worldRows ?? []) as { slug: string; family: string | null }[]);
  const cards = new Map(((cardRows ?? []) as { mandate_id: string; card: RoleCard }[]).map((c) => [c.mandate_id, c.card]));
  const mandates = new Map(((mandateRows ?? []) as { id: string; role_title: string | null; client_name: string | null; role_cluster: string | null; seniority_band: string | null; also_clusters: string[] | null }[]).map((m) => [m.id, m]));

  const scored: Scored[] = [];
  let skippedRoles = 0;
  await Promise.all(
    Array.from(byMandate.entries()).map(async ([mandateId, links]) => {
      const m = mandates.get(mandateId);
      const card = cards.get(mandateId);
      if (!m || !card || !m.role_cluster) { skippedRoles++; return; }
      const { data: rows } = await admin.rpc("role_match_rows", { p_ids: links.map((l) => l.candidate_id) });
      const ranked = rankCandidates(card, (rows ?? []) as MatchRow[], edges, (s) => nameOf.get(s) ?? s, { keepAll: true, also: m.also_clusters ?? [], families });
      const byCand = new Map(ranked.map((r) => [r.row.candidate_id, r]));
      for (const l of links) {
        const r = byCand.get(l.candidate_id);
        if (!r) continue;
        const ruled = r.knockouts.length > 0 || r.misses >= 2;
        scored.push({
          mandate_id: mandateId,
          role: m.role_title ?? "Role",
          client: m.client_name ?? "Client",
          name: r.row.full_name ?? "Unnamed",
          score: r.score,
          group: ruled ? "Ruled out" : r.bucket === "perfect" ? "Perfect" : r.bucket === "close" ? "Close" : "Stretch",
          knockouts: r.knockouts,
          liked: liked(l),
          passReason: l.client_pass_reason,
        });
      }
    })
  );

  const total = scored.length;
  const likedN = scored.filter((s) => s.liked).length;
  const passedN = total - likedN;

  // Within one role: how often does a liked person score above a passed one? 50% is a coin flip, 100% is perfect.
  let pairs = 0;
  let wins = 0;
  let topHits = 0;
  let topRoles = 0;
  const perMandate = new Map<string, Scored[]>();
  for (const s of scored) perMandate.set(s.mandate_id, [...(perMandate.get(s.mandate_id) ?? []), s]);
  for (const list of perMandate.values()) {
    const L = list.filter((s) => s.liked);
    const P = list.filter((s) => !s.liked);
    if (L.length === 0 || P.length === 0) continue;
    for (const a of L) for (const b of P) { pairs++; wins += a.score > b.score ? 1 : a.score === b.score ? 0.5 : 0; }
    topRoles++;
    if ([...list].sort((a, b) => b.score - a.score)[0].liked) topHits++;
  }

  const byGroup = GROUPS.map((g) => {
    const rs = scored.filter((s) => s.group === g);
    return { g, n: rs.length, liked: rs.filter((s) => s.liked).length };
  }).filter((x) => x.n > 0);

  const kinds = new Map<string, { liked: number; passed: number }>();
  for (const s of scored) for (const k of new Set(s.knockouts.map(kindOfKnockout))) {
    const cur = kinds.get(k) ?? { liked: 0, passed: 0 };
    if (s.liked) cur.liked++; else cur.passed++;
    kinds.set(k, cur);
  }
  const missedGood = scored.filter((s) => s.liked && s.group === "Ruled out").slice(0, 8);
  const wrongPicks = scored.filter((s) => !s.liked && (s.group === "Perfect" || s.group === "Close")).sort((a, b) => b.score - a.score).slice(0, 8);

  const th = "px-3 py-2 text-left text-[12px] font-medium text-slate-500";
  const td = "px-3 py-2 text-[14px] text-slate-700 dark:text-slate-200";
  const box = "mt-3 overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800";
  return (
    <div className="space-y-8">
      <section>
        <h2 className="text-[18px] font-semibold">Match backtest: would today&apos;s rules have picked the people clients liked?</h2>
        <p className="mt-1 max-w-3xl text-[14px] text-slate-500">
          Every person a client has answered on is scored again with the current rules, against the role as it is now, and compared with what the client did. Use it to check a change to the rules before it goes live. It reads today&apos;s profile and call data, some of which came after the client answered, and the numbers are small, so look for a pattern, not single cases.
        </p>
        <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            { k: "People checked", v: String(total), n: `${likedN} liked, ${passedN} passed` },
            { k: "Liked scored above passed", v: pairs ? `${Math.round((wins / pairs) * 100)}%` : "n/a", n: pairs ? `of ${pairs} pairs in the same role. 50% is a coin flip` : "needs a role with both" },
            { k: "Top pick was liked", v: topRoles ? `${topHits} of ${topRoles}` : "n/a", n: "roles where the client both liked and passed" },
            { k: "Roles not checked", v: String(skippedRoles), n: "no role card or role type" },
          ].map((t) => (
            <div key={t.k} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
              <p className="text-[24px] font-semibold tabular-nums">{t.v}</p>
              <p className="text-[13px] font-medium text-slate-700 dark:text-slate-200">{t.k}</p>
              <p className="text-[12px] text-slate-500">{t.n}</p>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h3 className="text-[16px] font-semibold">By group the rules gave them</h3>
        <div className={box}>
          <table className="min-w-full tabular-nums">
            <thead><tr><th className={th}>Group</th><th className={th}>People</th><th className={th}>Client liked</th><th className={th}>Liked share</th></tr></thead>
            <tbody>
              {byGroup.map((x) => (
                <tr key={x.g} className="border-t border-slate-100 dark:border-slate-800">
                  <td className={`${td} font-medium`}>{x.g}</td><td className={td}>{x.n}</td><td className={td}>{x.liked}</td><td className={td}>{pct(x.liked, x.n)}</td>
                </tr>
              ))}
              {byGroup.length === 0 && <tr><td className={td} colSpan={4}>No client answers to check yet.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="mt-2 max-w-3xl text-[13px] text-slate-500">If the rules work, Perfect and Close are liked more often than Stretch, and Ruled out the least. If Ruled out is liked as often as the rest, a rule is too strict.</p>
      </section>

      <section>
        <h3 className="text-[16px] font-semibold">Which reasons for ruling someone out were right?</h3>
        <div className={box}>
          <table className="min-w-full tabular-nums">
            <thead><tr><th className={th}>Reason</th><th className={th}>Client later liked</th><th className={th}>Client passed</th><th className={th}>Read</th></tr></thead>
            <tbody>
              {Array.from(kinds.entries()).sort((a, b) => b[1].liked + b[1].passed - (a[1].liked + a[1].passed)).map(([k, v]) => (
                <tr key={k} className="border-t border-slate-100 dark:border-slate-800">
                  <td className={`${td} font-medium`}>{k}</td><td className={td}>{v.liked}</td><td className={td}>{v.passed}</td>
                  <td className={td}>{v.liked > v.passed ? "Too strict: clients liked more than they passed" : v.liked === 0 ? "Held up" : "Mixed"}</td>
                </tr>
              ))}
              {kinds.size === 0 && <tr><td className={td} colSpan={4}>Nobody who was answered on had a named knockout.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="text-[16px] font-semibold">Liked by the client, but the rules ruled them out</h3>
          <ul className="mt-2 space-y-1.5 text-[14px] text-slate-700 dark:text-slate-200">
            {missedGood.map((s, i) => (<li key={i}><span className="font-medium">{s.name}</span> for {s.client} {s.role}: {s.knockouts.slice(0, 2).join("; ") || "two or more gaps"}</li>))}
            {missedGood.length === 0 && <li className="text-slate-500">None.</li>}
          </ul>
        </div>
        <div>
          <h3 className="text-[16px] font-semibold">Rated Perfect or Close, but the client passed</h3>
          <ul className="mt-2 space-y-1.5 text-[14px] text-slate-700 dark:text-slate-200">
            {wrongPicks.map((s, i) => (<li key={i}><span className="font-medium">{s.name}</span> for {s.client} {s.role}: {s.passReason ? s.passReason.replace(/_/g, " ") : "no reason recorded"}</li>))}
            {wrongPicks.length === 0 && <li className="text-slate-500">None.</li>}
          </ul>
        </div>
      </section>
    </div>
  );
}
