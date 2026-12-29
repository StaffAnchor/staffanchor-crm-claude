import { Suspense } from "react";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadCallToday } from "@/lib/call-today";
import { myClaimedIds } from "@/lib/claims";
import { daysAgoIso, GAPS_FILTER, type Queue } from "@/lib/people-queues";

const TABS: { key: Queue | null; label: string; title: string }[] = [
  { key: "call", label: "Call today", title: "Paid calls, call-backs, people who said yes and urgent roles first, then strong profiles up to 15" },
  { key: "new", label: "New this week", title: "Added in the last 7 days" },
  { key: "fits", label: "Fits an open role", title: "Strong or possible for an open role and not yet on it" },
  { key: "gaps", label: "New, missing CV or pay", title: "Added in the last 30 days without a CV or current pay" },
  { key: "untouched", label: "Nobody has contacted", title: "No recruiter has messaged, emailed or logged a call with them yet. Newest first" },
  { key: "claimed", label: "Claimed by me", title: "People you said you would reach out to. The ones lapsing soonest come first" },
  { key: null, label: "Everyone", title: "The whole database" },
];

function Row({ active, counts }: { active: Queue | null; counts: Partial<Record<string, number>> }) {
  return (
    <>
      {TABS.map((t) => {
        const on = active === t.key;
        const n = counts[t.key ?? "all"];
        return (
          <Link key={t.label} href={t.key ? `/candidates?queue=${t.key}` : "/candidates"} title={t.title} aria-current={on ? "page" : undefined} className={`relative flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 py-3 text-[15px] transition-colors ${on ? "font-semibold text-slate-900 dark:text-white" : n === 0 ? "font-medium text-slate-400 hover:text-slate-600 dark:text-slate-500" : "font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"}`}>
            {t.label}
            {n !== undefined && <span className={`rounded-full px-1.5 text-[12px] font-semibold tabular-nums leading-5 ${on ? "bg-teal-50 text-teal-800 dark:bg-teal-950/50 dark:text-teal-200" : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"}`}>{n.toLocaleString("en-IN")}</span>}
            {on && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-teal-600" />}
          </Link>
        );
      })}
    </>
  );
}

// Counted separately so a slow count never holds up the list itself.
async function Counted({ supabase, userId, active, total }: { supabase: SupabaseClient; userId: string | undefined; active: Queue | null; total: number }) {
  const head = () => supabase.from("candidates").select("id", { count: "exact", head: true });
  const [calls, fresh, fits, gaps, untouched, claimed] = await Promise.all([
    loadCallToday(supabase, userId).then((r) => r.ids.length).catch(() => undefined),
    head().gte("created_at", daysAgoIso(7)),
    supabase.from("candidate_role_fit").select("candidate_id", { count: "exact", head: true }).gt("suggested_count", 0),
    head().gte("created_at", daysAgoIso(30)).or(GAPS_FILTER),
    Promise.resolve(supabase.rpc("untouched_candidate_count")).then((r) => (typeof r.data === "number" || typeof r.data === "string" ? Number(r.data) : undefined)).catch(() => undefined),
    myClaimedIds(supabase, userId).then((ids) => ids.length).catch(() => undefined),
  ]);
  return <Row active={active} counts={{ claimed, untouched, call: calls, new: fresh.count ?? undefined, fits: fits.count ?? undefined, gaps: gaps.count ?? undefined, all: total }} />;
}

export default function QueueTabs(props: { supabase: SupabaseClient; userId: string | undefined; active: Queue | null; total: number }) {
  return (
    <nav className="flex gap-1 overflow-x-auto px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Work queues">
      <Suspense fallback={<Row active={props.active} counts={{ all: props.total }} />}>
        <Counted {...props} />
      </Suspense>
    </nav>
  );
}
