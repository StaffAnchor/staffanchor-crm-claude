import Link from "next/link";
import { Check, ChevronDown, Download, Trash2, X } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import CreateMandateForm from "./create-mandate-form";
import { type MandateSummary, type HealthSignal } from "./mandates-grid";
import RolesFeed from "./roles-feed";
import SavedViews from "@/components/saved-views";
import { Card } from "@/components/ui/card";
import MandateRequestLinkPanel from "@/components/mandate-request-link-panel";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { hoursAgoIso } from "@/lib/hours-ago";
import { CLIENT_LINK_COLUMNS, clientPile, isOverdue, type ClientLink } from "@/lib/client-status";

// A single filter group in the left sidebar: a field name, plus every
// distinct value seen for it across all mandates (so the list is always
// accurate, never a hardcoded guess), each rendered as a clickable link
// that narrows the table via a query param -- same underlying mechanism
// the status stat-tiles already use, just organized Zoho-style as a
// dedicated "filter by field" rail instead of being folded into the tiles.
type FilterGroup = { key: string; label: string; values: { value: string; label: string }[] };

// Matches the label set already used on the Candidates table (candidates-table.tsx)
// for these same three category values -- kept as a local constant here since
// there's no shared category-label module in the codebase yet.
const CATEGORY_LABEL: Record<string, string> = {
  b2b_sales: "B2B Sales",
  b2c_sales: "B2C Sales",
  non_sales: "Non-Sales",
};

function daysOpen(createdAt: string) {
  const ms = Date.now() - new Date(createdAt).getTime();
  return Math.max(0, Math.floor(ms / (1000 * 60 * 60 * 24)));
}

export default async function MandatesPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    archived?: string;
    category?: string;
    city?: string;
    client?: string;
    recruiter?: string;
    needs?: string;
    newClientId?: string;
    newClientName?: string;
  }>;
}) {
  const { status, archived, category, city, client, recruiter, needs, newClientId, newClientName } = await searchParams;
  const agingOnly = needs === "aging";
  const showArchived = archived === "1";
  const exportQS = [
    status ? `status=${encodeURIComponent(status)}` : "",
    showArchived ? "archived=1" : "",
    category ? `category=${encodeURIComponent(category)}` : "",
    city ? `city=${encodeURIComponent(city)}` : "",
    client ? `client=${encodeURIComponent(client)}` : "",
  ]
    .filter(Boolean)
    .join("&");
  const supabase = await createClient();

  const {
    data: { user: currentUser },
  } = await supabase.auth.getUser();

  // Every recruiter/admin/vendor in the org, for the "New mandate" staffing
  // picker and for resolving assignments -> display names everywhere else on
  // this page.
  const { data: recruiterProfiles } = await supabase
    .from("profiles")
    .select("id, full_name, email, role")
    .order("full_name", { ascending: true });
  const profileNameById: Record<string, string> = {};
  (recruiterProfiles ?? []).forEach((p) => {
    profileNameById[p.id] = p.full_name ?? p.email;
  });

  // Single source of truth for "who's staffed on this mandate" -- a mandate
  // can have more than one recruiter/vendor, so this is a full join rather
  // than a single owner_id column (see mandate-staffing-control.tsx).
  const { data: allAssignments } = await supabase.from("mandate_assignments").select("mandate_id, freelancer_id");
  const staffIdsByMandate: Record<string, string[]> = {};
  (allAssignments ?? []).forEach((a) => {
    (staffIdsByMandate[a.mandate_id] ??= []).push(a.freelancer_id);
  });

  let query = supabase
    .from("mandates")
    .select("id, client_name, role_title, category, sub_domain, city, status, is_archived, paused_reason, headcount, created_at, auto_match_results")
    .order("created_at", { ascending: false });
  // is_archived is a visibility flag, separate from status (a mandate can
  // be "filled" and archived, "on_hold" and archived, etc. -- see
  // archive-mandate-button.tsx). Default view hides archived mandates
  // regardless of which status tile is clicked; the "Archived" tile
  // explicitly asks to see them instead, still combinable with a status
  // filter (e.g. archived AND closed).
  query = query.eq("is_archived", showArchived);
  if (status) query = query.eq("status", status);
  if (category) query = query.eq("category", category);
  if (city) query = query.eq("city", city);
  if (client) query = query.eq("client_name", client);
  if (recruiter) {
    const mandateIdsForRecruiter = Object.entries(staffIdsByMandate)
      .filter(([, ids]) => ids.includes(recruiter))
      .map(([mandateId]) => mandateId);
    query = query.in("id", mandateIdsForRecruiter.length ? mandateIdsForRecruiter : ["00000000-0000-0000-0000-000000000000"]);
  }

  const { data: mandates } = await query;

  // Capped well above any realistic pipeline size at current volumes --
  // an unbounded select here was flagged in the July 2026 gap analysis as
  // a scaling risk. If this cap is ever actually hit, the KPI strip should
  // move to a server-side aggregate instead of raising the number further.
  const { data: links } = await fetchAllRows<ClientLink & { mandate_id: string; stage: string }>(supabase, "candidate_mandate_links", `mandate_id, ${CLIENT_LINK_COLUMNS}`);
  const countsByMandate: Record<string, number> = {};
  const submittedByMandate: Record<string, number> = {};
  const staleFeedbackByMandate: Record<string, number> = {};
  // Derived live from candidate_mandate_links (never a stored column) --
  // single source of truth for "how many of this mandate's openings have
  // we actually filled." See mandates.headcount / mandates/[id]/page.tsx.
  const placedByMandate: Record<string, number> = {};
  const checkedAt = new Date().getTime();
  (links ?? []).forEach((l) => {
    countsByMandate[l.mandate_id] = (countsByMandate[l.mandate_id] ?? 0) + 1;
    if (clientPile(l) !== null) {
      submittedByMandate[l.mandate_id] = (submittedByMandate[l.mandate_id] ?? 0) + 1;
    }
    if (l.stage === "placed") {
      placedByMandate[l.mandate_id] = (placedByMandate[l.mandate_id] ?? 0) + 1;
    }
    if (isOverdue(l, checkedAt)) {
      staleFeedbackByMandate[l.mandate_id] = (staleFeedbackByMandate[l.mandate_id] ?? 0) + 1;
    }
  });

  // Who applied through a job link in the last 48 hours, per role (only people still in that role's pipeline, the same
  // rule as the button on the role page, so the numbers match).
  const applied48ByMandate: Record<string, number> = {};
  {
    const { data: recent } = await supabase.from("audit_log").select("entity_id, detail").eq("action", "quick_apply_submitted").gte("at", hoursAgoIso(48)).limit(1000);
    const pairs = new Set<string>();
    for (const r of (recent ?? []) as { entity_id: string | null; detail: { mandate_id?: string } | null }[]) {
      if (r.entity_id && r.detail?.mandate_id) pairs.add(`${r.detail.mandate_id}|${r.entity_id}`);
    }
    const people = Array.from(new Set(Array.from(pairs).map((k) => k.split("|")[1])));
    if (people.length > 0) {
      const { data: inPipeline } = await supabase.from("candidate_mandate_links").select("mandate_id, candidate_id").in("candidate_id", people);
      for (const l of (inPipeline ?? []) as { mandate_id: string; candidate_id: string }[]) {
        if (pairs.has(`${l.mandate_id}|${l.candidate_id}`)) applied48ByMandate[l.mandate_id] = (applied48ByMandate[l.mandate_id] ?? 0) + 1;
      }
    }
  }

  // Single unfiltered scan of the mandates table covering both the stat
  // tiles (which need every mandate regardless of the status filter
  // currently applied) and the "existing clients" autocomplete list for
  // the New Mandate form -- these used to be two separate full-table
  // round trips even though they're reading the same rows.
  const { data: allMandates } = await supabase
    .from("mandates")
    .select("id, client_name, status, is_archived, created_at, category, city");
  const existingClients = Array.from(
    new Set((allMandates ?? []).map((r) => r.client_name).filter(Boolean))
  ).sort();
  // Status tiles count active (non-archived) mandates only, matching what
  // the default list actually shows -- a "filled" mandate that's also
  // archived shouldn't inflate the "Filled" tile a recruiter would click
  // expecting to see currently-visible rows. The Archived tile below counts
  // separately, across every status.
  const archivedCount = (allMandates ?? []).filter((m) => m.is_archived).length;
  const statusCounts: Record<string, number> = {};
  let agingCount = 0;
  (allMandates ?? []).filter((m) => !m.is_archived).forEach((m) => {
    statusCounts[m.status] = (statusCounts[m.status] ?? 0) + 1;
    if (m.status === "open" && daysOpen(m.created_at) >= 21 && !submittedByMandate[m.id]) {
      agingCount += 1;
    }
  });

  const filterGroups: FilterGroup[] = [
    {
      key: "category",
      label: "Function / Domain",
      values: Array.from(new Set((allMandates ?? []).map((m) => m.category).filter(Boolean) as string[]))
        .sort()
        .map((v) => ({ value: v, label: CATEGORY_LABEL[v] ?? v.replace("_", " ") })),
    },
    {
      key: "city",
      label: "City",
      values: Array.from(new Set((allMandates ?? []).map((m) => m.city).filter(Boolean) as string[]))
        .sort()
        .map((v) => ({ value: v, label: v })),
    },
    {
      key: "client",
      label: "Client",
      values: existingClients.map((v) => ({ value: v, label: v })),
    },
    {
      key: "recruiter",
      label: "Recruiter",
      // Only recruiters/vendors actually staffed on at least one mandate --
      // avoids a long dead list of every team member ever added.
      values: Array.from(new Set(Object.values(staffIdsByMandate).flat()))
        .map((id) => ({ value: id, label: profileNameById[id] ?? "Unknown" }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    },
  ];

  const mandateSummaries: MandateSummary[] = (mandates ?? []).map((m) => {
    const linked = countsByMandate[m.id] ?? 0;
    const submitted = submittedByMandate[m.id] ?? 0;
    const stale = staleFeedbackByMandate[m.id] ?? 0;
    const daysOpenNum = daysOpen(m.created_at);

    const signals: HealthSignal[] = [];
    if (m.status === "open" && linked === 0 && daysOpenNum >= 3) {
      signals.push({ label: "Needs sourcing", tone: "warning" });
    }
    if (stale > 0) {
      signals.push({ label: `${stale} awaiting client feedback`, tone: "danger" });
    }
    if (m.status === "open" && daysOpenNum >= 21 && submitted === 0) {
      signals.push({ label: "Aging, no submissions", tone: "warning" });
    }

    // Top AI-ranked candidate match, if one has already been computed --
    // either from the auto-run at mandate creation or a manual "Find
    // matches" click on the detail page. Reads the existing cached
    // `auto_match_results` column (matches are already sorted by score
    // descending), so surfacing it in the list costs zero extra AI calls.
    const rawMatches = m.auto_match_results as
      | { candidate_id: string; full_name: string; score: number; reason: string }[]
      | null;
    const topMatch = rawMatches && rawMatches.length > 0 ? rawMatches[0] : null;

    return {
      id: m.id,
      client_name: m.client_name,
      role_title: m.role_title,
      category: m.category,
      sub_domain: m.sub_domain,
      city: m.city,
      status: m.status,
      is_archived: m.is_archived,
      paused_reason: (m as { paused_reason?: string | null }).paused_reason ?? null,
      headcount: m.headcount,
      placed: placedByMandate[m.id] ?? 0,
      created_at: m.created_at,
      daysOpen: daysOpenNum,
      linked,
      applied48: applied48ByMandate[m.id] ?? 0,
      submitted,
      signals,
      staffIds: staffIdsByMandate[m.id] ?? [],
      staffNames: (staffIdsByMandate[m.id] ?? []).map((sid) => profileNameById[sid] ?? "Unknown"),
      topMatch: topMatch
        ? { candidateId: topMatch.candidate_id, name: topMatch.full_name, score: topMatch.score, reason: topMatch.reason }
        : null,
    };
  });

  const draftCount = statusCounts["draft"] ?? 0;
  // The "Needs a look" shortcut: open three weeks or more with nothing sent to the client.
  const shownSummaries = agingOnly ? mandateSummaries.filter((m) => m.status === "open" && m.daysOpen >= 21 && m.submitted === 0) : mandateSummaries;

  const activeFilters: Record<string, string | undefined> = {
    status,
    archived: showArchived ? "1" : undefined,
    category,
    city,
    client,
    recruiter,
    needs: agingOnly ? "aging" : undefined,
  };
  // Clicking an already-active value clears that one facet; clicking any
  // other value replaces it -- every other active facet is preserved either
  // way, so filters stack (e.g. category=b2b_sales&city=Mumbai together).
  // Preserving `archived` here matters so narrowing by category/city/etc.
  // while already looking at the Archived view doesn't silently drop back
  // to the active list.
  function filterHref(key: "category" | "city" | "client" | "recruiter" | "needs", value: string) {
    const next = { ...activeFilters, [key]: activeFilters[key] === value ? undefined : value };
    const qs = new URLSearchParams();
    Object.entries(next).forEach(([k, v]) => {
      if (v) qs.set(k, v);
    });
    const s = qs.toString();
    return s ? `/mandates?${s}` : "/mandates";
  }
  const hasAnyFilter = Boolean(status || showArchived || category || city || client || recruiter || agingOnly);

  const { count: needsTypeRaw } = await supabase.from("mandates").select("id", { count: "exact", head: true }).eq("status", "open").eq("is_archived", false).or("role_cluster.is.null,seniority_band.is.null");
  const needsTypeCount = needsTypeRaw ?? 0;

  const tabHref = (st: string | null, archivedTab = false) => {
    const qs = new URLSearchParams();
    if (st) qs.set("status", st);
    if (archivedTab) qs.set("archived", "1");
    (["category", "city", "client", "recruiter", "needs"] as const).forEach((k) => {
      if (activeFilters[k]) qs.set(k, activeFilters[k] as string);
    });
    const t = qs.toString();
    return t ? `/mandates?${t}` : "/mandates";
  };
  const activeTotal = Object.values(statusCounts).reduce((a, b) => a + b, 0);
  const tabs: { label: string; count: number; href: string; on: boolean }[] = [
    { label: "All", count: activeTotal, href: tabHref(null), on: !status && !showArchived },
    { label: "Open", count: statusCounts["open"] ?? 0, href: tabHref("open"), on: status === "open" && !showArchived },
    { label: "Drafts", count: statusCounts["draft"] ?? 0, href: tabHref("draft"), on: status === "draft" && !showArchived },
    { label: "On hold", count: statusCounts["on_hold"] ?? 0, href: tabHref("on_hold"), on: status === "on_hold" && !showArchived },
    { label: "Closed", count: statusCounts["closed"] ?? 0, href: tabHref("closed"), on: status === "closed" && !showArchived },
    ...((statusCounts["filled"] ?? 0) > 0 || status === "filled" ? [{ label: "Filled", count: statusCounts["filled"] ?? 0, href: tabHref("filled"), on: status === "filled" && !showArchived }] : []),
    { label: "Archived", count: archivedCount, href: tabHref(null, true), on: showArchived },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[1600px] justify-center gap-6 px-0 py-0 md:px-3 md:py-2 xl:gap-8">
      <div className="min-w-0 w-full max-w-[1300px] flex-1 border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900 md:border-x">
        <div className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90 md:top-14">
          <div className="flex gap-1 overflow-x-auto px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {tabs.map((t) => (
              <Link key={t.label} href={t.href} aria-current={t.on ? "page" : undefined} className={`relative flex shrink-0 items-center gap-1.5 px-3 py-3 text-[15px] transition-colors ${t.on ? "font-semibold text-slate-900 dark:text-white" : t.count === 0 ? "font-medium text-slate-400 hover:text-slate-600 dark:text-slate-500" : "font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"}`}>
                {t.label}
                <span className={`rounded-full px-1.5 text-[12px] font-semibold tabular-nums leading-5 ${t.on ? "bg-teal-50 text-teal-800 dark:bg-teal-950/50 dark:text-teal-200" : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"}`}>{t.count}</span>
                {t.on && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-teal-600" />}
              </Link>
            ))}
          </div>
        </div>

        {needsTypeCount > 0 && (
          <Link href="/mandates/role-types" className="block border-b border-slate-200/80 bg-amber-50/60 px-4 py-3 text-[15px] text-amber-900 hover:bg-amber-50 dark:border-slate-800 dark:bg-amber-950/20 dark:text-amber-200">
            <span className="font-semibold">{needsTypeCount} open {needsTypeCount === 1 ? "role has" : "roles have"} no role type yet,</span> so the system can&apos;t find people for {needsTypeCount === 1 ? "it" : "them"}. Set them all in one go →
          </Link>
        )}

        <div className="flex items-center gap-3 border-b border-slate-200/80 px-4 py-3.5 dark:border-slate-800">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal-50 text-[20px] font-semibold text-teal-700 dark:bg-teal-950/50 dark:text-teal-200">+</span>
          <Link href="#new-mandate" className="flex-1 text-[18px] text-slate-500 hover:text-slate-700 dark:text-slate-400">What role are we hiring for?</Link>
          <Link href="#new-mandate" className="rounded-full bg-teal-600 px-5 py-2 text-[15px] font-bold text-white transition-colors hover:bg-teal-500">New role</Link>
        </div>

        <div className="px-4 pt-3 empty:hidden"><SavedViews storageKey="sa_roles_views_v1" basePath="/mandates" /></div>
        <RolesFeed mandates={shownSummaries} />

        <div className="space-y-6 border-t border-slate-200/80 px-4 py-6 dark:border-slate-800">
          <MandateRequestLinkPanel />
          <Card id="new-mandate">
            <h2 className="text-[16px] font-semibold text-slate-900 dark:text-slate-100 mb-3">New role</h2>
            <CreateMandateForm
              existingClients={existingClients}
              recruiters={recruiterProfiles ?? []}
              currentUserId={currentUser?.id}
              prefillClientId={newClientId}
              prefillClientName={newClientName}
            />
          </Card>
        </div>
      </div>

      <aside className="sticky top-[4.5rem] hidden h-fit w-[300px] shrink-0 space-y-4 lg:block">
        <div className="rounded-2xl bg-slate-100/80 p-4 dark:bg-slate-800/60">
          <div className="flex items-center justify-between">
            <h2 className="text-[17px] font-bold text-slate-900 dark:text-slate-100">Filters</h2>
            {hasAnyFilter && <Link href="/mandates" className="text-[14px] font-medium text-teal-700 hover:underline dark:text-teal-300">Clear all</Link>}
          </div>
          {currentUser && (
            <Link href={filterHref("recruiter", currentUser.id)} aria-pressed={recruiter === currentUser.id} className={`mt-3 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[14px] font-semibold ${recruiter === currentUser.id ? "bg-teal-600 text-white" : "bg-white text-slate-700 ring-1 ring-inset ring-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700"}`}>
              {recruiter === currentUser.id ? <><Check className="h-3.5 w-3.5" /> My roles only</> : "Show my roles"}
            </Link>
          )}
          {filterGroups.some((g) => activeFilters[g.key]) && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {filterGroups.map((g) => {
                const cur = g.values.find((v) => v.value === activeFilters[g.key]);
                if (!cur || (g.key === "recruiter" && currentUser && cur.value === currentUser.id)) return null;
                return (
                  <Link key={g.key} href={filterHref(g.key as "category" | "city" | "client" | "recruiter", cur.value)} title={`Remove: ${cur.label}`} className="inline-flex max-w-full items-center gap-1 rounded-full bg-teal-50 px-2.5 py-1 text-[13px] font-semibold text-teal-800 hover:bg-teal-100 dark:bg-teal-950/50 dark:text-teal-200">
                    <span className="truncate">{cur.label}</span>
                    <X className="h-3 w-3 shrink-0" />
                  </Link>
                );
              })}
            </div>
          )}
          <div className="mt-3 divide-y divide-slate-200/70 dark:divide-slate-700">
            {filterGroups.map((group) => {
              const current = group.values.find((v) => v.value === activeFilters[group.key]);
              return (
                <details key={group.key} className="group/f py-2.5" open={Boolean(current)}>
                  <summary className="flex cursor-pointer list-none items-center gap-2 text-[15px] font-medium text-slate-800 dark:text-slate-200">
                    <span className="flex-1">{group.label}</span>
                    {!current && group.values.length > 0 && <span className="text-[13px] font-normal tabular-nums text-slate-400">{group.values.length}</span>}
                    <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open/f:rotate-180" />
                  </summary>
                  <div className="mt-1.5 max-h-44 space-y-0.5 overflow-y-auto">
                    {group.values.length === 0 ? (
                      <p className="px-2 text-[14px] text-slate-400">Nothing yet</p>
                    ) : (
                      group.values.map((v) => (
                        <Link key={v.value} href={filterHref(group.key as "category" | "city" | "client" | "recruiter", v.value)} title={v.label} className={`block truncate rounded-lg px-2 py-1 text-[14px] ${activeFilters[group.key] === v.value ? "bg-teal-50 font-semibold text-teal-800 dark:bg-teal-950/40 dark:text-teal-200" : "text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-900"}`}>
                          {v.label}
                        </Link>
                      ))
                    )}
                  </div>
                </details>
              );
            })}
          </div>
        </div>

        {(agingCount > 0 || draftCount > 0) && (
          <div className="rounded-2xl bg-slate-100/80 p-4 dark:bg-slate-800/60">
            <h2 className="text-[17px] font-bold text-slate-900 dark:text-slate-100">Needs a look</h2>
            <ul className="mt-2 space-y-1">
              {agingCount > 0 && (
                <li>
                  <Link href={filterHref("needs", "aging")} aria-current={agingOnly ? "true" : undefined} className={`flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-white dark:hover:bg-slate-900 ${agingOnly ? "bg-white ring-1 ring-teal-200 dark:bg-slate-900 dark:ring-teal-900" : ""}`}>
                    <span className="w-9 shrink-0 text-right text-[22px] font-semibold tabular-nums leading-none text-amber-700 dark:text-amber-300">{agingCount}</span>
                    <span className="text-[14px] leading-snug text-slate-700 dark:text-slate-300">open role{agingCount === 1 ? "" : "s"} three weeks old, nothing sent to the client</span>
                  </Link>
                </li>
              )}
              {draftCount > 0 && (
                <li>
                  <Link href="/mandates?status=draft" className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-white dark:hover:bg-slate-900">
                    <span className="w-9 shrink-0 text-right text-[22px] font-semibold tabular-nums leading-none text-slate-900 dark:text-slate-100">{draftCount}</span>
                    <span className="text-[14px] leading-snug text-slate-700 dark:text-slate-300">draft{draftCount === 1 ? "" : "s"} waiting to be reviewed</span>
                  </Link>
                </li>
              )}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap gap-x-4 gap-y-1 px-2 text-[14px] text-slate-500">
          <a href={`/api/export/mandates${exportQS ? `?${exportQS}` : ""}`} className="inline-flex items-center gap-1.5 hover:text-slate-800 hover:underline dark:hover:text-slate-200"><Download className="h-3.5 w-3.5" /> Export CSV</a>
          <Link href="/mandates/trash" className="inline-flex items-center gap-1.5 hover:text-slate-800 hover:underline dark:hover:text-slate-200"><Trash2 className="h-3.5 w-3.5" /> Recently deleted</Link>
        </div>
      </aside>
    </div>
  );
}
