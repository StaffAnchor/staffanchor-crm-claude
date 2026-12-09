import Link from "next/link";
import { Building2, MapPin, Briefcase, Users, Trophy, AlertTriangle } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import CreateClientForm from "./create-client-form";
import ClientLeaderboard, { type ClientLeaderRow } from "./client-leaderboard";
import { computeFunnel, pct } from "./funnel-utils";
import { StatTile } from "@/components/ui/stat-tile";
import { Card } from "@/components/ui/card";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";

export default async function ClientsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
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
    supabase.from("candidate_mandate_links").select("mandate_id, stage").limit(20000),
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

  const statTiles = [
    { label: "Clients", value: (clients ?? []).length, icon: Building2, accent: true },
    { label: "Open mandates", value: totalOpenMandates, icon: Briefcase },
    { label: "Total placed", value: totalPlaced, icon: Trophy },
    { label: "Needs attention", value: clientsNeedingAttention, icon: AlertTriangle },
  ];

  return (
    <div className="max-w-[1500px] mx-auto px-5 py-8">
      <div>
        <div className="flex items-baseline justify-between mb-5">
          <div>
            <h1 className="ros-page-title">Clients</h1>
            <p className="text-[14px] text-slate-500 dark:text-slate-400 mt-1">
              {(clients ?? []).length} client{(clients ?? []).length === 1 ? "" : "s"}
              {isPartnerView ? " you brought in" : " in your database"}
            </p>
          </div>
          <div className="flex items-center gap-2">
          {!isPartnerView && (
            <Link href="/client-acquisition/employer-inquiries" className="inline-flex items-center gap-2 rounded-full border border-slate-200 dark:border-slate-700 px-4 py-2 text-[14px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800">
              Website queries
              {websiteOpen > 0 && <span className="rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[12px] font-semibold">{websiteOpen} waiting</span>}
            </Link>
          )}
          <Link href="/clients/activity" className="rounded-full border border-slate-200 dark:border-slate-700 px-4 py-2 text-[14px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800">
            Client activity
          </Link>
          <details className="group relative">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-full bg-teal-600 px-4 py-2 text-[14px] font-semibold text-white hover:bg-teal-700 [&::-webkit-details-marker]:hidden">
              <span aria-hidden>+</span> New client
            </summary>
            <div className="absolute right-0 z-30 mt-2 w-[360px] max-w-[90vw]">
              <Card>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">New client</h2>
                <CreateClientForm />
              </Card>
            </div>
          </details>
          </div>
        </div>

        <div className="bg-slate-50/60 dark:bg-slate-800/50 rounded-ros-lg p-2 mb-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {statTiles.map((t) => {
              const Icon = t.icon;
              return (
                <div key={t.label}>
                  <StatTile label={t.label} value={t.value} icon={<Icon className="w-4 h-4" strokeWidth={2} />} accent={t.accent} />
                </div>
              );
            })}
          </div>
        </div>

        <ClientLeaderboard rows={leaderRows} />

        <form className="mb-4">
          <input
            name="q"
            defaultValue={q}
            placeholder="Search clients by name…"
            className="w-full rounded-ros-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-[14px] outline-none transition-colors duration-200 ease-ros focus:ring-2 focus:ring-teal-500/30 focus:border-teal-300 shadow-ros-sm"
          />
        </form>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {(clients ?? []).map((c) => {
            const stats = statsByClient[c.id] ?? { open: 0, total: 0, shortlisted: 0 };
            const funnel = funnelByClient[c.id];
            const oldestOpen = oldestOpenMandateByClient[c.id];
            const daysSinceOldestOpen = oldestOpen
              ? Math.floor((Date.now() - new Date(oldestOpen).getTime()) / (1000 * 60 * 60 * 24))
              : null;
            const needsAttention =
              daysSinceOldestOpen !== null && daysSinceOldestOpen >= STALE_DAYS && funnel.submittedPlus === 0;

            return (
              <Card key={c.id} interactive padded={false} className="p-0">
                <Link href={`/clients/${c.id}`} className="block p-5">
                  <div className="flex items-start justify-between mb-2 gap-2">
                    <p className="text-[16px] font-semibold text-slate-900 dark:text-slate-100 truncate">{c.name}</p>
                    {c.industry && (
                      <Badge tone="neutral" size="sm" className="normal-case tracking-normal shrink-0">
                        {c.industry}
                      </Badge>
                    )}
                  </div>
                  {c.owner_id && ownerNames[c.owner_id] && (
                    <p className="text-xs text-slate-400 mb-2 -mt-1">Owner: {ownerNames[c.owner_id]}</p>
                  )}
                  <div className="flex items-center gap-4 text-[13px] text-slate-500 dark:text-slate-400 mb-3">
                    {c.hq_city && (
                      <span className="flex items-center gap-1">
                        <MapPin className="w-3 h-3" /> {c.hq_city}
                      </span>
                    )}
                    <span className="flex items-center gap-1">
                      <Briefcase className="w-3 h-3" /> {stats.open} open / {stats.total} total
                    </span>
                    <span className="flex items-center gap-1">
                      <Users className="w-3 h-3" /> {stats.shortlisted} shortlisted
                    </span>
                  </div>

                  {funnel.submittedPlus > 0 && (
                    <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400 pt-3 border-t border-slate-100 dark:border-slate-800">
                      <span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">{pct(funnel.subToInterviewRate)}</span>{" "}
                        sub → interview
                      </span>
                      <span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">{funnel.placed}</span> placed
                      </span>
                    </div>
                  )}

                  {needsAttention && (
                    <div className="pt-3 mt-3 border-t border-slate-100 dark:border-slate-800">
                      <Badge tone="warning" size="sm" icon={<AlertTriangle className="w-2.5 h-2.5" />} className="normal-case tracking-normal">
                        No submissions in {daysSinceOldestOpen}d
                      </Badge>
                    </div>
                  )}
                </Link>
              </Card>
            );
          })}
        </div>

        {(clients ?? []).length === 0 && (
          <EmptyState
            icon={<Building2 className="w-6 h-6 text-slate-400" />}
            title={q ? "No clients match your search" : "No clients yet"}
            description={q ? undefined : "Add your first client with the New client button above."}
          />
        )}
      </div>

    </div>
  );
}
