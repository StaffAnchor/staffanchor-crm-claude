import Link from "next/link";
import SavedViews from "@/components/saved-views";
import { loadWaiting } from "@/lib/waiting-queue";
import { createClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import CreateClientForm from "./create-client-form";
import ClientLeaderboard, { type ClientLeaderRow } from "./client-leaderboard";
import { computeFunnel, pct } from "./funnel-utils";
import { Card } from "@/components/ui/card";

export default async function ClientsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; view?: string }>;
}) {
  const { q, view: viewParam } = await searchParams;
  const supabase = await createClient();

  // Partners bring clients in themselves, so a client not tied to any
  // partner (yet) or tied to someone else's book shouldn't clutter their
  // list -- everyone else (admin, recruiter, freelancer) keeps seeing the
  // full firm-wide list unchanged, since only Partner scoping was asked for.
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: viewerProfile } = user
    ? await supabase.from("profiles").select("role").eq("id", user.id).single()
    : { data: null };
  const isPartnerView = viewerProfile?.role === "partner";

  let query = supabase
    .from("clients")
    .select("id, name, industry, hq_city, website, created_at, owner_id")
    .order("name", { ascending: true });
  if (q) query = query.ilike("name", `%${q}%`);
  if (isPartnerView && user) query = query.eq("owner_id", user.id);

  // These three queries don't depend on each other, but were previously run
  // one after another -- each one waiting on the last round-trip to finish
  // before starting the next. Running them concurrently cuts this page's
  // database wait time to roughly the slowest single query instead of the
  // sum of all three, which is the main reason this page felt slow to load.
  // mandates previously had no .range()/.limit()/count-head at all, unlike
  // its candidate_mandate_links neighbor below (which at least has a
  // .limit(20000) safety net) -- meaning it silently truncated at
  // PostgREST's default 1000-row cap the moment the firm crossed 1000
  // mandates, corrupting statsByClient (per-client open/total/shortlisted
  // counts) and the oldest-open-mandate KPI with no error. Only 12 rows
  // live today, but this is the same truncation bug class already fixed
  // on Candidates (6e8720a) and Reports -- fixing it properly here too
  // rather than leaving a bomb for whenever mandate volume grows.
  const [{ data: clients }, { data: mandates }, { data: links }, { data: profiles }] = await Promise.all([
    query,
    fetchAllRows<{ id: string; client_id: string; status: string; created_at: string }>(
      supabase,
      "mandates",
      "id, client_id, status, created_at"
    ).then((r) => ({ data: r.data })),
    fetchAllRows<{ mandate_id: string; stage: string | null }>(supabase, "candidate_mandate_links", "mandate_id, stage"),
    supabase.from("profiles").select("id, full_name, email"),
  ]);

  // Unanswered website queries: new employer enquiries plus chat contacts nobody has handled.
  let websiteOpen = 0;
  if (!isPartnerView) {
    const { count: newEnquiries } = await supabase
      .from("employer_inquiries")
      .select("id", { count: "exact", head: true })
      .eq("kind", "employer")
      .eq("status", "new");
    websiteOpen += newEnquiries ?? 0;
    const svcKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const svcUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (svcKey && svcUrl) {
      const svc = createServiceClient(svcUrl, svcKey, { auth: { persistSession: false } });
      const { count: chatContacts } = await svc
        .from("public_assist_events")
        .select("id", { count: "exact", head: true })
        .eq("kind", "contact")
        .is("handled_at", null);
      websiteOpen += chatContacts ?? 0;
      // Employers who wrote on WhatsApp and have not had a reply from a person.
      const waiting = await loadWaiting(svc).catch(() => []);
      websiteOpen += waiting.filter((w) => w.kind === "employer").length;
    }
  }

  const ownerNames: Record<string, string> = {};
  (profiles ?? []).forEach((p) => {
    ownerNames[p.id] = p.full_name ?? p.email ?? "Unknown";
  });

  // Derived from `stage`, not the legacy `in_shortlist` flag -- in_shortlist
  // is only ever set by the public shortlist-link flow or the dedicated
  // toggle button, so candidates moved via the Stage dropdown (the common
  // path) were being silently excluded from this count.
  const SHORTLISTED_STAGES = new Set(["client_shortlisted", "offer", "placed"]);
  const shortlistedByMandate: Record<string, number> = {};
  (links ?? []).forEach((l) => {
    if (l.stage && SHORTLISTED_STAGES.has(l.stage)) {
      shortlistedByMandate[l.mandate_id] = (shortlistedByMandate[l.mandate_id] ?? 0) + 1;
    }
  });

  const statsByClient: Record<string, { open: number; total: number; shortlisted: number }> = {};
  const clientIdByMandate: Record<string, string> = {};
  const oldestOpenMandateByClient: Record<string, string> = {};
  (mandates ?? []).forEach((m) => {
    if (!m.client_id) return;
    clientIdByMandate[m.id] = m.client_id;
    const stats = (statsByClient[m.client_id] ??= { open: 0, total: 0, shortlisted: 0 });
    stats.total += 1;
    if (m.status === "open") {
      stats.open += 1;
      const existing = oldestOpenMandateByClient[m.client_id];
      if (!existing || new Date(m.created_at) < new Date(existing)) {
        oldestOpenMandateByClient[m.client_id] = m.created_at;
      }
    }
    stats.shortlisted += shortlistedByMandate[m.id] ?? 0;
  });

  const stagesByClient: Record<string, (string | null)[]> = {};
  (links ?? []).forEach((l) => {
    const clientId = clientIdByMandate[l.mandate_id];
    if (!clientId) return;
    (stagesByClient[clientId] ??= []).push(l.stage);
  });

  const funnelByClient: Record<string, ReturnType<typeof computeFunnel>> = {};
  (clients ?? []).forEach((c) => {
    funnelByClient[c.id] = computeFunnel(stagesByClient[c.id] ?? []);
  });

  const leaderRows: ClientLeaderRow[] = (clients ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    stats: funnelByClient[c.id],
  }));

  // Health signal: a client with an open mandate that's had zero
  // submissions after 14+ days is worth a nudge -- same "days open, no
  // progress" pattern used for mandate cards, rolled up to the client
  // level since that's who a recruiter actually follows up with.
  const STALE_DAYS = 14;
  let clientsNeedingAttention = 0;
  (clients ?? []).forEach((c) => {
    const oldestOpen = oldestOpenMandateByClient[c.id];
    const funnel = funnelByClient[c.id];
    if (oldestOpen && funnel.submittedPlus === 0) {
      const daysSince = Math.floor((Date.now() - new Date(oldestOpen).getTime()) / (1000 * 60 * 60 * 24));
      if (daysSince >= STALE_DAYS) clientsNeedingAttention += 1;
    }
  });

  const totalOpenMandates = Object.values(statsByClient).reduce((sum, s) => sum + s.open, 0);
  const totalPlaced = Object.values(funnelByClient).reduce((sum, f) => sum + f.placed, 0);

  const view = viewParam === "open" || viewParam === "attention" ? viewParam : "all";
  const attentionOf = (c: { id: string }) => {
    const oldestOpen = oldestOpenMandateByClient[c.id];
    if (!oldestOpen || funnelByClient[c.id].submittedPlus !== 0) return null;
    const d = Math.floor((Date.now() - new Date(oldestOpen).getTime()) / (1000 * 60 * 60 * 24));
    return d >= STALE_DAYS ? d : null;
  };
  const openClients = (clients ?? []).filter((c) => (statsByClient[c.id]?.open ?? 0) > 0).length;
  const visible = (clients ?? []).filter((c) => (view === "open" ? (statsByClient[c.id]?.open ?? 0) > 0 : view === "attention" ? attentionOf(c) !== null : true));
  const tabHref = (v: string) => {
    const qs = new URLSearchParams();
    if (v !== "all") qs.set("view", v);
    if (q) qs.set("q", q);
    const t = qs.toString();
    return t ? `/clients?${t}` : "/clients";
  };
  const tabs = [
    { key: "all", label: "All", count: (clients ?? []).length },
    { key: "open", label: "With open roles", count: openClients },
    { key: "attention", label: "Needs attention", count: clientsNeedingAttention },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[1600px] justify-center gap-6 md:px-3 md:py-2 xl:gap-8">
      <div className="min-w-0 w-full max-w-[1300px] flex-1 bg-white dark:bg-slate-900 md:border-x md:border-slate-200/80 md:dark:border-slate-800">
        <div className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90 md:top-14">
          <div className="flex overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {tabs.map((t) => (
              <Link key={t.key} href={tabHref(t.key)} className={`relative shrink-0 whitespace-nowrap px-4 py-3.5 text-[15px] transition-colors ${view === t.key ? "font-bold text-slate-900 dark:text-white" : "font-medium text-slate-500 hover:bg-slate-100/70 dark:text-slate-400 dark:hover:bg-slate-800/60"}`}>
                {t.label}
                <span className="ml-1.5 text-[13px] font-normal tabular-nums text-slate-400">{t.count}</span>
                {view === t.key && <span className="absolute inset-x-3 bottom-0 h-1 rounded-full bg-teal-600" />}
              </Link>
            ))}
          </div>
        </div>

        <div className="px-4 pt-3 empty:hidden"><SavedViews storageKey="sa_clients_views_v1" basePath="/clients" /></div>
        <div className="relative flex items-center gap-3 border-b border-slate-200/80 px-4 py-3.5 dark:border-slate-800">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal-50 text-[20px] font-semibold text-teal-700 dark:bg-teal-950/50 dark:text-teal-200">+</span>
          <span className="min-w-0 flex-1 truncate text-[18px] text-slate-500 dark:text-slate-400">Who is the new client?</span>
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center rounded-full bg-teal-600 px-5 py-2 text-[15px] font-bold text-white transition-colors hover:bg-teal-500 [&::-webkit-details-marker]:hidden">New client</summary>
            <div className="absolute right-4 top-full z-30 mt-1 w-[360px] max-w-[90vw]">
              <Card>
                <h2 className="mb-3 text-[16px] font-semibold text-slate-900 dark:text-slate-100">New client</h2>
                <CreateClientForm />
              </Card>
            </div>
          </details>
        </div>

        <form className="border-b border-slate-200/80 px-4 py-2.5 dark:border-slate-800">
          {view !== "all" && <input type="hidden" name="view" value={view} />}
          <input
            name="q"
            defaultValue={q}
            placeholder="Search clients by name"
            className="w-full rounded-full border border-transparent bg-slate-100 px-4 py-2 text-[15px] outline-none placeholder:text-slate-500 focus:border-teal-500 focus:bg-white focus:ring-1 focus:ring-teal-500 dark:bg-slate-800 dark:focus:bg-slate-900"
          />
        </form>

        <ul>
          {visible.map((c) => {
            const stats = statsByClient[c.id] ?? { open: 0, total: 0, shortlisted: 0 };
            const funnel = funnelByClient[c.id];
            const attn = attentionOf(c);
            const meta = [c.industry, c.hq_city, c.owner_id && ownerNames[c.owner_id] ? `Owner ${ownerNames[c.owner_id]}` : null].filter(Boolean).join(" · ");
            const counts = [
              `${stats.open} open of ${stats.total} role${stats.total === 1 ? "" : "s"}`,
              stats.shortlisted > 0 ? `${stats.shortlisted} shortlisted` : null,
              funnel.placed > 0 ? `${funnel.placed} placed` : null,
              funnel.submittedPlus > 0 ? `${pct(funnel.subToInterviewRate)} of those sent reach interview` : null,
            ].filter(Boolean).join(" · ");
            return (
              <li key={c.id} className="group relative flex gap-3 border-b border-slate-200/80 px-4 py-4 transition-colors hover:bg-slate-50/80 dark:border-slate-800 dark:hover:bg-slate-800/40">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal-50 text-[16px] font-semibold text-teal-800 dark:bg-teal-950/50 dark:text-teal-200">{(c.name || "?").trim().charAt(0).toUpperCase()}</span>
                <div className="min-w-0 flex-1 lg:grid lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1.5fr)_minmax(0,0.9fr)] lg:items-center lg:gap-8">
                  <div className="min-w-0">
                    <Link href={`/clients/${c.id}`} className="line-clamp-2 text-[17px] font-bold leading-snug text-slate-900 after:absolute after:inset-0 dark:text-slate-100">{c.name}</Link>
                    {meta && <p className="mt-0.5 truncate text-[15px] text-slate-500 dark:text-slate-400">{meta}</p>}
                  </div>
                  <p className="mt-1.5 text-[15px] text-slate-700 dark:text-slate-300 lg:mt-0">{counts}</p>
                  <div>{attn !== null && <p className="mt-1 text-[14px] text-amber-700 dark:text-amber-300 lg:mt-0">Nobody sent to them in {attn} days</p>}</div>
                </div>
              </li>
            );
          })}
        </ul>

        {visible.length === 0 && (
          <p className="px-4 py-12 text-center text-[15px] text-slate-500">
            {q ? "No client matches that search." : view === "attention" ? "Nothing needs attention right now." : view === "open" ? "No client has an open role." : "No clients yet. Add the first with New client."}
          </p>
        )}

        <details className="border-t border-slate-200/80 px-4 py-4 dark:border-slate-800">
          <summary className="cursor-pointer text-[15px] font-medium text-slate-700 dark:text-slate-200">Which clients convert best</summary>
          <div className="mt-3"><ClientLeaderboard rows={leaderRows} /></div>
        </details>
      </div>

      <aside className="sticky top-[4.5rem] hidden h-fit w-[300px] shrink-0 space-y-4 lg:block">
        {!isPartnerView && (
          <Link href="/client-acquisition/employer-inquiries" className="block rounded-2xl bg-slate-100/80 p-4 transition-colors hover:bg-slate-100 dark:bg-slate-800/60 dark:hover:bg-slate-800">
            <h2 className="text-[18px] font-bold text-slate-900 dark:text-slate-100">Website queries</h2>
            <p className="mt-1 text-[15px] text-slate-700 dark:text-slate-300">
              {websiteOpen > 0 ? <><span className="font-semibold text-amber-700 dark:text-amber-300">{websiteOpen} waiting</span> for an answer</> : "Nothing waiting"}
            </p>
          </Link>
        )}
        <div className="rounded-2xl bg-slate-100/80 p-4 dark:bg-slate-800/60">
          <h2 className="text-[18px] font-bold text-slate-900 dark:text-slate-100">Right now</h2>
          <dl className="mt-2 space-y-1.5 text-[15px] text-slate-700 dark:text-slate-300">
            <div className="flex justify-between"><dt>Clients</dt><dd className="font-semibold tabular-nums">{(clients ?? []).length}</dd></div>
            <div className="flex justify-between"><dt>Open roles</dt><dd className="font-semibold tabular-nums">{totalOpenMandates}</dd></div>
            <div className="flex justify-between"><dt>People placed</dt><dd className="font-semibold tabular-nums">{totalPlaced}</dd></div>
            <div className="flex justify-between"><dt>Need attention</dt><dd className={`font-semibold tabular-nums ${clientsNeedingAttention > 0 ? "text-amber-700 dark:text-amber-300" : ""}`}>{clientsNeedingAttention}</dd></div>
          </dl>
        </div>
        <div className="px-2 text-[14px] text-slate-500">
          <Link href="/clients/activity" className="hover:text-slate-800 hover:underline dark:hover:text-slate-200">Client activity</Link>
        </div>
      </aside>
    </div>
  );
}
