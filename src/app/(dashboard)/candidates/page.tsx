import Link from "next/link";
import type { ReactNode } from "react";
import { SlidersHorizontal, AlertTriangle, Upload, FolderKanban, Sparkles } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { loadPaidCalls, loadOwedCallIds, owedFirst } from "@/lib/paid-calls";
import { loadClaimInfo, myClaimedIds, type ClaimInfo } from "@/lib/claims";
import type { RowClaims } from "@/components/claims/claim-chips";
import { loadCallToday } from "@/lib/call-today";
import { after } from "next/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { ROLE_SCORE_VERSION, scoreLinksByRoleCard } from "@/lib/role-score";
import { asQueue, daysAgoIso, GAPS_FILTER } from "@/lib/people-queues";
import QueueTabs from "./queue-tabs";
import SavedViews from "./saved-views";
import ReadinessStrip from "./readiness-strip";
import TopTierCard from "./top-tier-card";
import CandidatesFilterBar, { type HeaderCounts } from "./candidates-filter-bar";
import type { ReadinessOverview } from "@/lib/readiness";
import ProfileGroupsStrip from "./profile-groups-strip";
import type { GroupOverview, CvCoverage } from "@/lib/profile-groups";
import CandidatesTable from "./candidates-table";
import {
  industryOptions,
  employmentStatusOptions,
  highestQualificationOptions as QUALIFICATION_OPTIONS,
  workModeOptions,
  roleLevelOptions,
  languageOptions,
  b2bSalesMotionTypeOptions,
  b2cSalesMotionOptions,
  profileTypeOptions,
  level1OptionsForProfileType,
  secondarySpecializationGroups,
} from "@/lib/candidate-options";
import { STAGES as MANDATE_STAGES } from "@/lib/mandate-stage";
import { TourTooltip } from "@/components/ui/tour-tooltip";
import CandidatesSubNav from "./candidates-sub-nav";

// Primary Specialization filter must show the *actual* taxonomy recruiters
// pick from on the intake form (grouped by Current Profile Type), not just
// whatever sub_domain strings happen to already exist in the candidates
// table -- a DB scan silently drops any specialization no candidate has
// been tagged with yet, which is exactly backwards for a filter meant to
// help recruiters find candidates by what they're hiring for.
const PRIMARY_SPECIALIZATION_GROUPS = profileTypeOptions.map((pt) => ({
  group: pt.label,
  options: level1OptionsForProfileType(pt.value),
}));
const CANONICAL_PRIMARY_SPECIALIZATIONS = new Set(PRIMARY_SPECIALIZATION_GROUPS.flatMap((g) => g.options));

// Bulk CV Upload (and any future non-portal ingestion path) lands here too,
// alongside the three original mechanisms -- keeps "how a candidate entered
// the system" as one closed set instead of drifting into free text.
const SOURCE_CHANNEL_OPTIONS = ["Naukri", "LinkedIn", "IIMJobs", "Monster", "Referral", "Other"];

// role_type is stored in segment_data as "IC" or "Team Lead" (see ApplyForm's
// mapping in jobs-staffanchor-clean) -- distinct from the UI labels used on
// the intake form, so the filter values below match the stored strings.
const ROLE_TYPE_FILTER_OPTIONS = [
  { value: "IC", label: "Individual Contributor" },
  { value: "Team Lead", label: "Leading a Team" },
];
import { MiniStat, StatSection } from "@/components/ui/mini-stat";
import OfferJoiningDrilldown from "./offer-joining-drilldown";
import { MultiSelectFilter } from "@/components/ui/multi-select-filter";
import { FUNDING_FILTER_OPTIONS, STAGE_LABEL as FUNDING_LABEL, fundingFilterStages } from "@/lib/funding-stage";
import { fetchPaged } from "@/lib/fetch-all-rows";

// "More filters" panel is grouped into named sections (rather than one long
// wrapped row) so it reads as a designed control surface instead of a form
// dump -- each section title doubles as a scan anchor for "is X filterable?".
function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-w-[220px]">
      <p className="text-xs font-medium text-slate-400 dark:text-slate-500 uppercase tracking-wide mb-2">{title}</p>
      <div className="flex flex-wrap items-end gap-3">{children}</div>
    </div>
  );
}
function FilterField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">{label}</label>
      {children}
    </div>
  );
}

// Active-filter removable pill -- was 10 near-identical inline className
// strings (bg-teal-50/emerald-50/orange-50 + ring + text-[13px], repeated
// per filter type) collapsed into one component driven by the same
// semantic tone vocabulary as the shared Badge primitive, so "what does
// this color mean" stays consistent with the rest of the app instead of
// being re-decided per filter.
const ACTIVE_FILTER_TONE_CLASSES = {
  accent: "bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 ring-teal-200/60 dark:ring-teal-800/60",
  success:
    "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 ring-emerald-200/60 dark:ring-emerald-800/60",
  warning:
    "bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 ring-amber-200/60 dark:ring-amber-800/60",
} as const;

function ActiveFilterChip({
  href,
  tone = "accent",
  children,
}: {
  href: string;
  tone?: keyof typeof ACTIVE_FILTER_TONE_CLASSES;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={`text-ros-body-sm font-medium px-3 py-1 rounded-full ring-1 transition-all duration-200 ease-ros ${ACTIVE_FILTER_TONE_CLASSES[tone]}`}
    >
      {children}
    </Link>
  );
}

const STATUS_LABEL: Record<string, string> = {
  awaiting_input: "Awaiting Input",
  lead: "Lead",
  registered: "Registered",
  under_review: "Under Review",
  // candidates.status (profile lifecycle) -- disambiguated from
  // candidate_mandate_links.stage's own "shortlisted" and "client_shortlisted"
  // values below, which used to read as the same word (gap #7, July 2026 audit).
  shortlisted: "Shortlisted (profile)",
  submitted: "Submitted",
  client_interview: "Client Interview",
  offer: "Offer",
  placed: "Placed",
  alumni: "Alumni",
  inactive: "Inactive",
};

// Labels for candidate_mandate_links.stage (the per-mandate pipeline, see
// lib/mandate-stage.ts) -- distinct from STATUS_LABEL above, which is now
// profile-lifecycle-only. A candidate can be "Client Shortlisted" on one
// mandate and "Rejected" on another at the same time, so these counts are
// "how many candidates have at least one mandate at this stage," not a
// single mutually-exclusive bucket like the status funnel above.
const STAGE_LABEL: Record<string, string> = {
  sourced: "Sourced",
  screened: "Screened",
  shortlisted: "Shortlisted (recruiter)",
  submitted: "Submitted",
  client_interview: "Client Interview",
  client_shortlisted: "Client Shortlisted",
  offer: "Offer",
  placed: "Placed",
  pulled_back: "Pulled Back (from client shortlist)",
  rejected: "Rejected",
};

// Every created_by value that has its own tile; anything else is counted under "Other" so the tiles
// always add up to the total.
const KNOWN_ORIGINS = ["quick_apply", "self_registration", "candidate_self_signup", "recruiter_created", "bulk_resume_upload", "bulk_import", "naukri_export"];

const ORIGIN_LABEL: Record<string, string> = {
  naukri_export: "Naukri Export",
  quick_apply: "Job Quick Apply",
  self_registration: "Build Your Profile",
  candidate_self_signup: "Build Your Profile",
  recruiter_created: "Recruiter Created (one at a time)",
  bulk_resume_upload: "Bulk CV Upload",
  bulk_import: "One-Time Upload (Zoho)",
  browser_extension: "LinkedIn (Chrome Extension)",
  linkedin_sourced: "LinkedIn (Manual Sourcing)",
};


const PRACTICE_GROUP_LABEL_ORDER: { value: "enterprise_sales" | "b2c_sales" | "functional"; label: string }[] = [
  { value: "enterprise_sales", label: "Enterprise Sales & GTM" },
  { value: "b2c_sales", label: "B2C Sales & Consumer Sales" },
  { value: "functional", label: "Functional Practices" },
];


const RECOMMENDATIONS = ["Strong Fit", "Fit with Reservations", "Not a Fit"];

const NOTICE_PERIODS = ["Immediate", "15 days", "30 days", "60 days", "90 days"];

const JOB_STABILITY_OPTIONS = ["Stable", "Some Movement", "Frequent Job-Hopper"];
const RELOCATION_VERIFIED_OPTIONS = ["Yes", "No", "Conditional"];
const SCORE_OPTIONS = [1, 2, 3, 4, 5];

// 90 days back, as an ISO timestamp. A helper so the date read stays out of the render body.
function topTierCutoffIso(): string {
  return new Date(Date.now() - 90 * 86400000).toISOString();
}

const SALES_GROUPS = ["b2b_sales", "b2c_sales"];

type SearchParams = {
  q?: string;
  sort?: string;
  top?: string;
  ready?: string;
  missing?: string;
  category?: string;
  status?: string;
  min_ctc?: string;
  max_ctc?: string;
  min_exp?: string;
  recommendation?: string;
  sub_domain?: string;
  notice_period?: string;
  job_stability?: string;
  relocation_verified?: string;
  min_communication?: string;
  min_confidence?: string;
  min_coachability?: string;
  location?: string;
  secondary_domain?: string;
  current_industry?: string;
  previous_industry?: string;
  origin?: string;
  incomplete?: string;
  rating?: string;
  from?: string;
  to?: string;
  recruiter?: string;
  placed_only?: string;
  page?: string;
  /** Rows per page: 25, 50 (default) or 100. Each row carries a lot of editable cells, so 100 rows is a heavy page. */
  size?: string;
  ids?: string;
  queue?: string;
  mandate?: string;
  mandate_stage?: string;
  employment_status?: string;
  highest_qualification?: string;
  work_mode?: string;
  open_to_relocation?: string;
  role_level?: string;
  role_type?: string;
  language?: string;
  b2b_motion?: string;
  b2c_motion?: string;
  source_channel?: string;
  // Drill-down under Source -- which recruiter/staff member actually
  // created the record, for the recruiter-driven origin values
  // (recruiter_created / bulk_resume_upload / browser_extension /
  // linkedin_sourced). Filters on candidates.created_by_user.
  source_recruiter?: string;
  owner?: string;
  practice?: string;
  // Funding stage of the current or last company (seed, series_a, series_b_plus, or funded for any of them).
  funding?: string;
  // Profile group (B2B / B2C / Non-Sales) and, for Non-Sales, its sub-group. 'review' and 'waiting' are the two side tiles.
  group?: string;
  subgroup?: string;
};

const PAGE_SIZES = [25, 50, 100];
const DEFAULT_PAGE_SIZE = 50;

function owedFirstRows<T extends { id: string }>(rows: T[], owed: string[]): T[] {
  const at = new Map(owed.map((id, i) => [id, i]));
  return [...rows].sort((a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0));
}

export default async function CandidatesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const supabase = await createClient();

  const {
    data: { user: currentUser },
  } = await supabase.auth.getUser();

  const pageNum = Math.max(1, parseInt(params.page ?? "1", 10) || 1);
  const requestedSize = parseInt(params.size ?? "", 10);
  const PAGE_SIZE = PAGE_SIZES.includes(requestedSize) ? requestedSize : DEFAULT_PAGE_SIZE;
  const rangeFrom = (pageNum - 1) * PAGE_SIZE;
  const rangeTo = rangeFrom + PAGE_SIZE - 1;

  // Performance fix: this page used to fire off around a dozen Supabase
  // round trips one after another -- profile lookup, four filter-id
  // resolutions, the practices list, recruiter name, open mandates, team
  // members, and two full-table scans for the KPI header -- each one a
  // real network round trip (this app runs on Vercel iad1, the Supabase
  // project is ap-northeast-1), so the fixed per-hop latency alone stacked
  // into multiple seconds even when every individual query was fast. None
  // of these depend on each other's *results* (only on `currentUser` and
  // the raw `params`, both already available), so they all fire together
  // instead of one after another. This is exactly what made switching
  // filters (e.g. clearing "Placed") feel slow -- every navigation reran
  // this entire waterfall from scratch.
  const [
    currentProfileRes,
    recruiterLinksRes,
    mandateLinksRes,
    stageLinksRes,
    allPracticesRes,
    practiceLinksRes,
    recruiterProfileRes,
    openMandatesRes,
    teamMembersRes,
    allRowsRes,
    allStageLinksRes,
    offerJoiningDetailRes,
    groupOverviewRes,
    readinessRes,
    coverageRes,
    headerCountsRes,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ]: any[] = await Promise.all([
    currentUser
      ? supabase.from("profiles").select("role").eq("id", currentUser.id).single()
      : Promise.resolve({ data: null }),
    // Resolved once, up front, so it can be reused identically by both the
    // page-of-rows query and the filtered-count query below (so pagination
    // and the "N candidates" total always agree on exactly the same
    // underlying candidate ID set).
    params.recruiter
      ? params.placed_only
        ? supabase
            .from("candidate_mandate_links")
            .select("candidate_id")
            .eq("added_by", params.recruiter)
            .eq("stage", "placed")
        : supabase.from("candidate_mandate_links").select("candidate_id").eq("added_by", params.recruiter)
      : Promise.resolve({ data: null }),
    // Same resolve-then-reuse pattern, for the Mandates table's
    // "Applications" column -- clicking the count needs to land here
    // already filtered to just that mandate's linked candidates.
    params.mandate
      ? supabase.from("candidate_mandate_links").select("candidate_id").eq("mandate_id", params.mandate)
      : Promise.resolve({ data: null }),
    // "Client Shortlisted" / "Submitted" / etc. on the KPI tiles and Hiring
    // pipeline strip live on candidate_mandate_links.stage rather than
    // candidates.status (see Phase 1 of the pipeline-stage split) -- so
    // filtering by one of those stages means resolving which candidates
    // have at least one mandate link at that stage first, same
    // resolve-then-.in("id", ...) pattern as recruiter/mandate above.
    params.mandate_stage
      ? supabase.from("candidate_mandate_links").select("candidate_id").in("stage", params.mandate_stage.split(","))
      : Promise.resolve({ data: null }),
    // Practice taxonomy (17-practice list) -- needed unconditionally since
    // both the filter dropdown and the Practice table column need the full
    // id->name/group lookup regardless of whether a practice filter is active.
    supabase.from("practices").select("id, name, group_name").order("sort_order", { ascending: true }),
    // Same resolve-then-.in("id", ...) pattern as recruiter/mandate above --
    // candidate_practices is a join table, so "filter by practice" means
    // resolving matching candidate ids first, not a direct .eq() on candidates.
    params.practice
      ? supabase.from("candidate_practices").select("candidate_id").in("practice_id", params.practice.split(","))
      : Promise.resolve({ data: null }),
    params.recruiter
      ? supabase.from("profiles").select("full_name, email").eq("id", params.recruiter).single()
      : Promise.resolve({ data: null }),
    supabase
      .from("mandates")
      .select("id, role_title, client_name")
      .eq("status", "open")
      .order("created_at", { ascending: false }),
    // Every recruiter/admin, for the Owner column's reassign dropdown and
    // the "My Candidates" pill -- one shared fetch instead of each
    // row/filter hitting profiles separately.
    supabase.from("profiles").select("id, full_name, email").in("role", ["recruiter", "admin"]).order("full_name"),
    // Single unfiltered scan of the candidates table covering both the
    // sub-domain filter dropdown and the status/origin stat tiles -- these
    // used to be two separate full-table round trips even though they're
    // reading the same rows; combining the column list halves the
    // redundant traffic without changing any of the derived numbers.
    //
    // PostgREST caps any single .select() response at 1000 rows by default,
    // silently -- no error, no warning, just a truncated array. The
    // candidates table crossed that line this week (1069 rows) and every
    // KPI tile derived from this query (Total Candidates, New Additions,
    // Job Apply/Profile Registrations/Bulk Uploads/Zoho counts, incomplete-
    // profile count) quietly went stale at whatever the first 1000 rows
    // happened to total, instead of erroring -- reported live as "Total
    // Candidates stuck at 1000 despite new signups today." fetchAllRows
    // pages through with .range() until a page comes back short, so this
    // keeps working correctly as the table keeps growing past 1000, 2000,
    // etc., not just today's fix for today's row count.
    supabase.rpc("candidate_facets"),
    // Pipeline progress (Submitted / Client Interview / Client Shortlisted /
    // Offer / Placed) lives on candidate_mandate_links.stage, per mandate --
    // not candidates.status. Counting "distinct candidates with at least
    // one mandate at this stage" here, same as the KPI tiles below read.
    fetchPaged<{ candidate_id: string; stage: string; date_of_joining: string | null; rejected_from_stage: string | null }>(
      (from, to) => supabase.from("candidate_mandate_links").select("candidate_id, stage, date_of_joining, rejected_from_stage").order("id").range(from, to),
    ),
    // Enriched (name + client + role) rows for just the three "Offer &
    // Joining" buckets -- the KPI counts above only need bare candidate
    // ids, but the click-through drilldown (see OfferJoiningDrilldown)
    // needs enough to render a readable table without a second round trip
    // when a tile is clicked. Small result set (current offer/placed/
    // pulled-back rows only), so this is cheap even though it duplicates
    // some of the ids already in allStageLinksRes.
    supabase
      .from("candidate_mandate_links")
      .select(
        "candidate_id, mandate_id, stage, date_of_joining, candidates(full_name), mandates(role_title, client_name)"
      )
      .in("stage", ["offer", "placed", "pulled_back"]),
    // The numbers for the group tiles, readiness strip, CV coverage line and header chips, fetched in
    // the same wave as everything else so they cost no extra round trips.
    supabase.rpc("profile_group_overview"),
    supabase.rpc("readiness_overview"),
    supabase.rpc("cv_coverage"),
    supabase.rpc("candidate_header_counts", { p_owner: currentUser?.id ?? null }),
  ]);

  const currentProfile = currentProfileRes.data as { role: string } | null;
  const isAdmin = currentProfile?.role === "admin";
  const recruiterCandidateIds: string[] | null = params.recruiter
    ? Array.from(new Set(((recruiterLinksRes.data ?? []) as { candidate_id: string }[]).map((l) => l.candidate_id)))
    : null;
  const mandateCandidateIds: string[] | null = params.mandate
    ? Array.from(new Set(((mandateLinksRes.data ?? []) as { candidate_id: string }[]).map((l) => l.candidate_id)))
    : null;
  const mandateStageCandidateIds: string[] | null = params.mandate_stage
    ? Array.from(new Set(((stageLinksRes.data ?? []) as { candidate_id: string }[]).map((l) => l.candidate_id)))
    : null;
  const allPracticesForFilter = allPracticesRes.data as { id: string; name: string; group_name: string }[] | null;
  // "Strong profiles" / "Weak profiles" chips: resolve the rated candidates
  // first, same resolve-then-.in("id", ...) pattern as practice above.
  const ratingCandidateIds: string[] | null =
    params.rating === "strong" || params.rating === "weak"
      ? (((await supabase.from("candidate_profile_ratings").select("candidate_id").eq("rating", params.rating)).data ?? []) as { candidate_id: string }[]).map((r) => r.candidate_id)
      : null;
  const practiceCandidateIds: string[] | null = params.practice
    ? Array.from(new Set(((practiceLinksRes.data ?? []) as { candidate_id: string }[]).map((l) => l.candidate_id)))
    : null;
  const fundingStages = fundingFilterStages(params.funding);
  const recruiterName: string | null = params.recruiter
    ? ((recruiterProfileRes.data as { full_name: string | null; email: string } | null)?.full_name ??
      (recruiterProfileRes.data as { full_name: string | null; email: string } | null)?.email ??
      null)
    : null;
  const openMandates = openMandatesRes.data as { id: string; role_title: string; client_name: string }[] | null;
  const teamMembers = teamMembersRes.data as { id: string; full_name: string | null; email: string }[] | null;
  // One small database summary replaces downloading the whole candidates table on every visit (it was three requests and
  // grew with every new profile). The same numbers, counted in the database.
  type Facets = { total?: number; sub_domains?: string[]; locations?: string[]; status_counts?: Record<string, number>; created_by_counts?: Record<string, number>; new_today?: number; new_wtd?: number; new_mtd?: number; new_last_month?: number; assessed?: number };
  const facets = (allRowsRes.data ?? {}) as Facets;
  const allStageLinks = allStageLinksRes.data as
    | { candidate_id: string; stage: string; date_of_joining: string | null; rejected_from_stage: string | null }[]
    | null;

  // Top tier filter: the people in the chosen tier, best pay-to-experience ratio first, and the slice for this page.
  let topIds: string[] | null = null;
  let topPageIds: string[] | null = null;
  if (params.top === "top" || params.top === "ask" || params.top === "call") {
    const tier = params.top === "top" ? "top" : params.top === "ask" ? "ask_open" : "worth_a_call";
    const { data: tierRows } = await supabase.from("candidate_top_tier").select("candidate_id, pay_ratio").eq("tier", tier).order("pay_ratio", { ascending: false, nullsFirst: false }).limit(5000);
    topIds = ((tierRows ?? []) as { candidate_id: string }[]).map((r) => r.candidate_id);
    topPageIds = topIds.slice(rangeFrom, rangeTo + 1);
  }

  // Work queues. "Call today" and "Fits an open role" keep their own order, so they page the same way as top tier.
  const queue = asQueue(params.queue);
  let callWhy: Record<string, string> = {};
  if (queue === "call") {
    const today = await loadCallToday(supabase, currentUser?.id);
    topIds = today.ids;
    callWhy = today.why;
  } else if (queue === "fits") {
    const { data: fitOrder } = await supabase.from("candidate_role_fit").select("candidate_id").gt("suggested_count", 0).order("strong_count", { ascending: false }).order("suggested_count", { ascending: false }).limit(1000);
    topIds = ((fitOrder ?? []) as { candidate_id: string }[]).map((r) => r.candidate_id);
  } else if (queue === "untouched") {
    const { data: untouched } = await supabase.rpc("untouched_candidate_ids", { p_limit: 3000 });
    topIds = (untouched ?? []) as string[];
  } else if (queue === "claimed") {
    topIds = await myClaimedIds(supabase, currentUser?.id);
  }
  // Anyone still waiting for the call they paid for sits at the top of every list they belong to.
  const owedIds = await loadOwedCallIds(supabase);
  if (topIds) topIds = owedFirst(topIds, owedIds);
  if (topIds) topPageIds = topIds.slice(rangeFrom, rangeTo + 1);

  // Applies every filter to a given query builder. Shared by the data query
  // (below) and the count query so page-of-rows and total-matching-count
  // can never drift out of sync with each other.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function applyFilters(q: any): any {
    let qq = q;
    if (queue === "new") qq = qq.gte("created_at", daysAgoIso(7));
    if (queue === "gaps") qq = qq.gte("created_at", daysAgoIso(30)).or(GAPS_FILTER);
    if (params.q) {
      // Recruiters reference candidates by their internal candidate_number
      // (e.g. "C-000123" or just "123") when discussing them out loud or in
      // Slack -- so a search that looks like a number (with or without the
      // C-/# prefix we display) should also match on that column exactly,
      // not just fall through to a fuzzy name/email/employer match.
      const numericMatch = params.q.trim().match(/^(?:c-?|#)?0*(\d+)$/i);
      if (numericMatch) {
        qq = qq.or(
          `full_name.ilike.%${params.q}%,email.ilike.%${params.q}%,current_employer.ilike.%${params.q}%,candidate_number.eq.${Number(numericMatch[1])}`
        );
      } else {
        qq = qq.or(
          `full_name.ilike.%${params.q}%,email.ilike.%${params.q}%,current_employer.ilike.%${params.q}%`
        );
      }
    }
    if (params.category) qq = qq.eq("category", params.category);
    // Top tier (see the candidate_top_tier view): top = all five tests passed, ask = strong but not yet confirmed open,
    // call = passes pay and experience, communication not rated yet.
    // The people are looked up once in the view (below) and only those rows are loaded. Filtering by the computed column
    // instead made the database re-check the rule for every row (about 5 seconds), which with the sort ran past the limit.
    if (topPageIds) qq = qq.in("id", topPageIds.length ? topPageIds : ["00000000-0000-0000-0000-000000000000"]);
    if (params.ready && ["ready", "almost", "needs_work"].includes(params.ready)) qq = qq.eq("readiness_tier", params.ready);
    if (params.missing && /^[a-z_]+$/.test(params.missing)) qq = qq.contains("readiness_missing", [params.missing]);
    if (params.group === "review") qq = qq.eq("profile_group_needs_review", true);
    else if (params.group === "unread") qq = qq.not("resume_file_url", "is", null).contains("readiness_missing", ["cv_read"]);
    else if (params.group === "nocv") qq = qq.is("resume_file_url", null);
    else if (params.group === "waiting") qq = qq.eq("profile_group_confidence", "low").eq("profile_group_needs_review", false);
    else if (params.group) qq = qq.eq("profile_group", params.group);
    if (params.subgroup) {
      if (params.subgroup === "Other / unspecified") qq = qq.is("profile_subgroup", null);
      else qq = qq.eq("profile_subgroup", params.subgroup);
    }
    if (params.status) qq = qq.in("status", params.status.split(","));
    if (params.min_ctc) qq = qq.gte("current_fixed_ctc", Number(params.min_ctc));
    if (params.max_ctc) qq = qq.lte("current_fixed_ctc", Number(params.max_ctc));
    if (params.min_exp) qq = qq.gte("total_experience_years", Number(params.min_exp));
    // sub_domain filter values are URI-component-encoded before they ever
    // reach the URL (see legacySubDomains/legacySubDomainOptions below) --
    // canonical taxonomy values never contain a comma so encoding is a
    // no-op for them, but pre-taxonomy legacy values on file can (e.g.
    // "Inside Sales (B2C), EdTech, BFSI ..."), and a raw comma there would
    // collide with this filter's own comma-joined URL encoding (same class
    // of bug fixed for current_location -- see locationOptions above).
    // decodeURIComponent reverses that safely for every token whether or
    // not it was actually encoded.
    if (params.sub_domain)
      qq = qq.in("sub_domain", params.sub_domain.split(",").map((v) => decodeURIComponent(v)));
    // Prefix match (not exact .in()) -- see locationOptions above for why:
    // stored values are sometimes bare city ("Hyderabad") and sometimes
    // "City, State" ("Hyderabad, Telangana"), and options here are always
    // just the city, so ilike("City%") is what actually catches both.
    if (params.location) {
      const cities = params.location.split(",").map((c) => c.trim()).filter(Boolean);
      if (cities.length > 0) {
        qq = qq.or([...cities.map((c) => `city_canonical.eq.${c}`), ...cities.map((c) => `current_location.ilike.${c}%`)].join(","));
      }
    }
    if (params.secondary_domain) qq = qq.overlaps("secondary_sub_domains", params.secondary_domain.split(","));
    // segment_data.languages_known / .b2b_sales_motion_type are jsonb arrays
    // nested inside the segment_data column (not their own top-level array
    // columns like secondary_sub_domains above), so containment needs the
    // 'cs' (contains) jsonb operator against the JSON path expression rather
    // than .contains(). b2c motion lives at segment_data.motion (mirrors the
    // key ApplyForm.tsx actually writes -- see jobs-staffanchor ApplyForm.tsx).
    if (params.language) {
      const vals = params.language.split(",");
      qq = qq.or(vals.map((v) => `segment_data->languages_known.cs.${JSON.stringify([v])}`).join(","));
    }
    if (params.b2b_motion) {
      const vals = params.b2b_motion.split(",");
      qq = qq.or(vals.map((v) => `segment_data->b2b_sales_motion_type.cs.${JSON.stringify([v])}`).join(","));
    }
    if (params.b2c_motion) {
      const vals = params.b2c_motion.split(",");
      qq = qq.or(vals.map((v) => `segment_data->motion.cs.${JSON.stringify([v])}`).join(","));
    }
    if (params.source_channel) qq = qq.in("source_channel", params.source_channel.split(","));
    // "me" resolves to the signed-in recruiter's own id so a single shared
    // link/bookmark ("My Candidates") works for whoever is logged in,
    // rather than baking in one recruiter's uuid.
    if (params.owner) {
      qq = qq.eq("owner_id", params.owner === "me" ? currentUser?.id ?? "00000000-0000-0000-0000-000000000000" : params.owner);
    }
    if (params.current_industry) qq = qq.in("current_industry", params.current_industry.split(","));
    if (params.previous_industry) {
      const vals = params.previous_industry.split(",");
      qq = qq.overlaps("industries", vals);
      // The exclude-if-also-current-industry behavior only makes
      // unambiguous sense for a single selected value -- with multiple
      // values selected it's no longer clear which one should exclude,
      // so it's dropped rather than guessed at.
      if (vals.length === 1) qq = qq.neq("current_industry", vals[0]);
    }
    if (params.origin === "other") qq = qq.or(`created_by.is.null,created_by.not.in.(${KNOWN_ORIGINS.join(",")})`);
    else if (params.origin) qq = qq.in("created_by", params.origin.split(","));
    if (params.source_recruiter) qq = qq.in("created_by_user", params.source_recruiter.split(","));
    if (params.incomplete) qq = qq.in("status", ["awaiting_input", "lead"]);
    if (params.ids) {
      const idList = params.ids.split(",").map((s) => s.trim()).filter(Boolean);
      qq = qq.in("id", idList.length ? idList : ["00000000-0000-0000-0000-000000000000"]);
    }
    if (params.from) qq = qq.gte("created_at", params.from);
    if (params.to) qq = qq.lte("created_at", `${params.to}T23:59:59.999`);
    if (recruiterCandidateIds) {
      qq = qq.in("id", recruiterCandidateIds.length ? recruiterCandidateIds : ["00000000-0000-0000-0000-000000000000"]);
    }
    if (mandateCandidateIds) {
      qq = qq.in("id", mandateCandidateIds.length ? mandateCandidateIds : ["00000000-0000-0000-0000-000000000000"]);
    }
    if (mandateStageCandidateIds) {
      qq = qq.in("id", mandateStageCandidateIds.length ? mandateStageCandidateIds : ["00000000-0000-0000-0000-000000000000"]);
    }
    if (ratingCandidateIds) {
      qq = qq.in("id", ratingCandidateIds.length ? ratingCandidateIds : ["00000000-0000-0000-0000-000000000000"]);
    }
    if (practiceCandidateIds) {
      qq = qq.in("id", practiceCandidateIds.length ? practiceCandidateIds : ["00000000-0000-0000-0000-000000000000"]);
    }
    // Joined in the query itself (see baseQuery) rather than as a list of ids, which gets too long for a link once many people match.
    if (fundingStages.length) qq = qq.overlaps("candidate_funding.stages", fundingStages);
    if (params.notice_period) qq = qq.in("notice_period", params.notice_period.split(","));
    if (params.employment_status) qq = qq.in("current_employment_status", params.employment_status.split(","));
    if (params.highest_qualification) qq = qq.in("highest_qualification", params.highest_qualification.split(","));
    if (params.work_mode) qq = qq.in("work_mode", params.work_mode.split(","));
    if (params.open_to_relocation) qq = qq.eq("open_to_relocation", params.open_to_relocation);
    if (params.role_level) qq = qq.in("segment_data->>role_level", params.role_level.split(","));
    if (params.role_type) qq = qq.eq("segment_data->>role_type", params.role_type);
    if (params.recommendation) {
      qq = qq.in("recruiter_assessment->>overall_recommendation", params.recommendation.split(","));
    }
    if (params.job_stability) {
      qq = qq.in("recruiter_assessment->>job_stability", params.job_stability.split(","));
    }
    if (params.relocation_verified) {
      qq = qq.in("recruiter_assessment->>relocation_verified", params.relocation_verified.split(","));
    }
    if (params.min_communication) {
      qq = qq.gte("recruiter_assessment->>communication_score", params.min_communication);
    }
    if (params.min_confidence) {
      qq = qq.gte("recruiter_assessment->>confidence_score", params.min_confidence);
    }
    if (params.min_coachability) {
      qq = qq.gte("recruiter_assessment->>coachability_score", params.min_coachability);
    }
    return qq;
  }

  const baseQuery = () => supabase
    .from("candidates")
    .select(
      `id, candidate_number, full_name, email, phone, current_location, current_employer, current_job_title, category, profile_group, profile_subgroup, profile_group_also, profile_group_needs_review, profile_group_reason, city_canonical, employer_canonical, readiness_score, readiness_tier, readiness_missing, sub_domain, secondary_sub_domains, current_industry, industries, total_experience_years, current_fixed_ctc, expected_fixed_ctc, notice_period, current_employment_status, highest_qualification, work_mode, open_to_relocation, status, created_by, created_by_user, recruiter_assessment, segment_data, owner_id, verification_level, resume_file_url, ai_summary, stability_score, created_at, updated_at${fundingStages.length ? ", candidate_funding!inner(stages)" : ""}`
    )
    .order(params.sort === "updated" ? "updated_at" : "created_at", { ascending: false });
  // Lists without their own order page as: owed calls first, then everyone else by date.
  type Listed = { data: Array<Record<string, unknown> & { id: string; resume_file_url: string | null }> | null; error: { message: string } | null };
  const pinned = !topIds && owedIds.length ? owedFirstRows(((await applyFilters(baseQuery().in("id", owedIds))) as Listed).data ?? [], owedIds) : [];
  const pinnedHere = pinned.slice(rangeFrom, rangeTo + 1);
  const restFrom = Math.max(0, rangeFrom - pinned.length);
  const restTo = rangeTo - pinned.length;
  const others = () => (pinned.length ? baseQuery().not("id", "in", `(${pinned.map((c) => c.id).join(",")})`) : baseQuery());
  const query = topIds ? applyFilters(baseQuery()) : restTo >= restFrom ? applyFilters(others().range(restFrom, restTo)) : Promise.resolve({ data: [], error: null });
  const countQuery = topIds
    ? Promise.resolve({ count: topIds.length })
    : applyFilters(supabase.from("candidates").select(fundingStages.length ? "id, candidate_funding!inner(stages)" : "id", { count: "exact", head: true }));

  const [
    { data: candidates, error },
    { count: filteredCount },
  ] = (await Promise.all([query, countQuery])) as [
    {
      data: Array<Record<string, unknown> & { id: string; resume_file_url: string | null }> | null;
      error: { message: string } | null;
    },
    { count: number | null },
  ];
  if (pinnedHere.length) candidates?.unshift(...pinnedHere);
  if (topIds && candidates) {
    const rank = new Map(topIds.map((id, i) => [id, i]));
    candidates.sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
  }
  const totalFiltered = filteredCount ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE));
  const rangeStart = totalFiltered === 0 ? 0 : rangeFrom + 1;
  const rangeEnd = Math.min(rangeFrom + PAGE_SIZE, totalFiltered);

  // Batch-generate resume signed URLs in one Storage API call instead of
  // leaving each table row to fire its own createSignedUrl request on
  // mount -- with the Resume column visible (the default), that used to
  // mean up to 100 separate client-side round trips per page load. One
  // batched createSignedUrls call here covers every row's resume at once.
  const resumePaths = Array.from(
    new Set(
      (candidates ?? [])
        .map((c) => c.resume_file_url)
        .filter((p): p is string => Boolean(p))
        .map((p) => p.replace(/^resumes\//, ""))
    )
  );
  const candidateIds = (candidates ?? []).map((c) => c.id);

  // These three depend on `candidates` (just fetched above) but not on each
  // other, so they run together rather than one after another -- same
  // reasoning as the initial lookup wave.
  const [signedBatchRes, candidatePracticeRowsRes, linkRowsRes] = await Promise.all([
    // CV links are no longer prepared for all 100 rows on every visit; the Preview button asks for its own when pressed.
    Promise.resolve({ data: null as { signedUrl?: string | null; error?: unknown; path?: string | null }[] | null }),
    candidateIds.length > 0
      ? supabase
          .from("candidate_practices")
          .select("candidate_id, practice_id, seniority_band, is_primary")
          .in("candidate_id", candidateIds)
      : Promise.resolve({ data: null }),
    candidateIds.length > 0
      ? supabase
          .from("candidate_mandate_links")
          .select("candidate_id, mandate_id, added_by, created_at, matched_at, match_assessment, match_source, match_score_breakdown, mandates(role_title, client_name, status)")
          .in("candidate_id", candidateIds)
      : Promise.resolve({ data: null }),
  ]);

  // Batch-generate resume signed URLs in one Storage API call instead of
  // leaving each table row to fire its own createSignedUrl request on
  // mount -- with the Resume column visible (the default), that used to
  // mean up to 100 separate client-side round trips per page load. One
  // batched createSignedUrls call above covers every row's resume at once.
  const resumeUrlByPath: Record<string, string> = {};
  (signedBatchRes.data ?? []).forEach((s: { signedUrl?: string | null; error?: unknown; path?: string | null }) => {
    if (s.signedUrl && !s.error && s.path) resumeUrlByPath[s.path] = s.signedUrl;
  });

  // Practice tags for every visible row, batched in one query (same
  // "resolve once, attach per-row" pattern as the resume-signed-url batch
  // above) rather than each row fetching its own candidate_practices.
  const practicesByCandidateId: Record<string, { name: string; seniority_band: string; is_primary: boolean }[]> = {};
  const practiceNameById = new Map((allPracticesForFilter ?? []).map((p) => [p.id, p.name]));
  (
    (candidatePracticeRowsRes.data ?? []) as {
      candidate_id: string;
      practice_id: string;
      seniority_band: string;
      is_primary: boolean;
    }[]
  ).forEach((row) => {
    const name = practiceNameById.get(row.practice_id);
    if (!name) return;
    const list = practicesByCandidateId[row.candidate_id] ?? [];
    list.push({ name, seniority_band: row.seniority_band, is_primary: row.is_primary });
    practicesByCandidateId[row.candidate_id] = list;
  });

  // Open roles each person on this page looks right for (strong or possible, not in that pipeline yet).
  const fitPageIds = (candidates ?? []).map((c) => c.id as string);
  const { data: fitRows } = fitPageIds.length
    ? await supabase.from("candidate_role_fit").select("candidate_id, suggested_count, strong_count, top_roles").in("candidate_id", fitPageIds)
    : { data: [] };
  const fitById = new Map(((fitRows ?? []) as { candidate_id: string; suggested_count: number; strong_count: number; top_roles: unknown }[]).map((r) => [r.candidate_id, r]));

  // Funding stage of each person's current or last company, for the small tag next to the employer.
  const { data: fundingRows } = fitPageIds.length
    ? await supabase.from("candidate_funding").select("candidate_id, stages, companies").in("candidate_id", fitPageIds)
    : { data: [] };
  const fundingById = new Map(((fundingRows ?? []) as { candidate_id: string; stages: string[]; companies: string[] }[]).map((r) => [r.candidate_id, r]));

  const candidatesWithResumeUrls = (candidates ?? []).map((c) => ({
    ...c,
    funding: fundingById.get(c.id as string) ?? null,
    role_fit: fitById.get(c.id as string) ?? null,
    resume_signed_url: c.resume_file_url ? resumeUrlByPath[c.resume_file_url.replace(/^resumes\//, "")] ?? null : null,
    practices: practicesByCandidateId[c.id] ?? [],
  }));
  // Who on this page is in the Talent Pool, so the list can show it.
  const poolTiers: Record<string, "top" | "strong" | "watch"> = {};
  {
    const pageIds = (candidates ?? []).map((c) => c.id as string);
    if (pageIds.length > 0) {
      const { data: poolRows } = await supabase.from("talent_pool_entries").select("candidate_id, tier").in("candidate_id", pageIds);
      for (const p of (poolRows ?? []) as { candidate_id: string; tier: "top" | "strong" | "watch" }[]) poolTiers[p.candidate_id] = p.tier;
    }
  }
  // Who on this page added a voice note (with an application or on WhatsApp), so the list can show a mic.
  const voiceIds: string[] = [];
  {
    const pageIds = (candidates ?? []).map((c) => c.id as string);
    if (pageIds.length > 0) {
      const [{ data: voiceRows }, { data: waVoiceRows }] = await Promise.all([
        supabase.from("application_voice_notes").select("candidate_id").in("candidate_id", pageIds),
        supabase.from("whatsapp_messages").select("candidate_id").in("candidate_id", pageIds).eq("direction", "inbound").eq("raw_payload->>type", "audio"),
      ]);
      voiceIds.push(...Array.from(new Set([...((voiceRows ?? []) as { candidate_id: string }[]), ...((waVoiceRows ?? []) as { candidate_id: string }[])].map((v) => v.candidate_id))));
    }
  }
  type Assessment = { recommendation?: string; positives?: string[]; red_flags?: string[]; missing?: string[] } | null;
  type LinkRow = { candidate_id: string; mandate_id: string; added_by: string | null; created_at: string; match_assessment: Assessment; match_source: string | null; matched_at: string | null; match_score_breakdown: { ver?: number } | null; mandates: unknown };
  const mandateLinksByCandidate: Record<string, { mandate_id: string; role_title: string; client_name: string; applied: boolean; fit: string | null; fit_reason: string | null }[]> = {};
  // When what we know about each person last changed. Role types and "what they sell" are worked out overnight, after the
  // first fit read, so a read older than that is out of date.
  const knownSince = new Map<string, number>();
  const tagged = new Set<string>();
  const noteChange = (id: string, at: string | null | undefined) => {
    if (at) knownSince.set(id, Math.max(knownSince.get(id) ?? 0, new Date(at).getTime()));
  };
  for (const c of candidates ?? []) noteChange(c.id, c.updated_at as string | null);
  if (candidateIds.length > 0) {
    const [{ data: tagRows }, { data: sellRows }] = await Promise.all([
      supabase.from("candidate_role_tags").select("candidate_id, updated_at").in("candidate_id", candidateIds),
      supabase.from("candidate_selling_profiles").select("candidate_id, generated_at").in("candidate_id", candidateIds),
    ]);
    for (const r of (tagRows ?? []) as { candidate_id: string; updated_at: string | null }[]) {
      tagged.add(r.candidate_id);
      noteChange(r.candidate_id, r.updated_at);
    }
    for (const r of (sellRows ?? []) as { candidate_id: string; generated_at: string | null }[]) noteChange(r.candidate_id, r.generated_at);
  }
  const createdAt = new Map((candidates ?? []).map((c) => [c.id, c.created_at as string]));
  const dayAgo = new Date(daysAgoIso(1)).getTime();
  const shortAsk = (m: string) =>
    m.replace(" (confirm on call)", "").replace(/^What they do is not clear yet$/, "what they do").replace(/^Level not clear$/, "level").replace(/^What they sell is not known yet$/, "what they sell").replace(/^City not clear$/, "city").replace(/^Experience not known yet$/, "experience").replace(/^Pay expectation not known yet$/, "pay");
  // Applications whose fit was read under older rules (or never by the role card) are read again after the page is sent,
  // the same way a role page already does it.
  const toRescore = new Map<string, string[]>();
  ((linkRowsRes.data ?? []) as unknown as LinkRow[]).forEach((row) => {
    const mandate = row.mandates as { role_title: string; client_name: string; status: string } | null;
    if (!mandate) return;
    const read = row.match_assessment;
    const rec = read?.recommendation ?? null;
    const ask = read?.missing?.length ? `Ask: ${read.missing.slice(0, 3).map(shortAsk).join(", ")}` : null;
    const justArrived = !tagged.has(row.candidate_id) && new Date(createdAt.get(row.candidate_id) ?? 0).getTime() > dayAgo;
    const reason =
      rec === "Not a Fit"
        ? (read?.red_flags?.[0] ?? null)
        : rec === "Needs a call"
          ? justArrived
            ? "New today, role type is read overnight"
            : [ask, read?.positives?.[0]].filter(Boolean).join(" · ") || null
          : (read?.red_flags?.[0] ?? ask ?? read?.positives?.[0] ?? null);
    const list = mandateLinksByCandidate[row.candidate_id] ?? [];
    list.push({ mandate_id: row.mandate_id, role_title: mandate.role_title, client_name: mandate.client_name, applied: !row.added_by, fit: rec, fit_reason: reason });
    mandateLinksByCandidate[row.candidate_id] = list;
    if (!row.added_by && mandate.status === "open" && (row.match_source !== "role_card" || row.match_score_breakdown?.ver !== ROLE_SCORE_VERSION || (!!row.matched_at && (knownSince.get(row.candidate_id) ?? 0) > new Date(row.matched_at).getTime() + 60_000))) {
      toRescore.set(row.mandate_id, [...(toRescore.get(row.mandate_id) ?? []), row.candidate_id]);
    }
  });
  if (toRescore.size > 0) {
    after(async () => {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (!url || !key) return;
      const admin = createServiceClient(url, key, { auth: { persistSession: false } });
      for (const [mandateId, ids] of Array.from(toRescore).slice(0, 10)) await scoreLinksByRoleCard(admin, mandateId, ids).catch(() => {});
    });
  }

  // For quick-apply people, the job they first applied to (shown under Source). Read from the
  // application log, which keeps it even if the person is later taken off that role.
  const sourceJobByCandidate: Record<string, { mandate_id: string; role_title: string; client_name: string; more: number }> = {};
  {
    const quickIds = (candidates ?? []).filter((c) => c.created_by === "quick_apply").map((c) => c.id as string);
    if (quickIds.length > 0) {
      const { data: applyRows } = await supabase
        .from("audit_log")
        .select("entity_id, detail")
        .eq("action", "quick_apply_submitted")
        .in("entity_id", quickIds)
        .order("at", { ascending: true });
      const appliedTo = new Map<string, string[]>();
      for (const row of (applyRows ?? []) as { entity_id: string; detail: { mandate_id?: string } | null }[]) {
        const mandateId = row.detail?.mandate_id;
        if (!mandateId) continue;
        const list = appliedTo.get(row.entity_id) ?? [];
        if (!list.includes(mandateId)) list.push(mandateId);
        appliedTo.set(row.entity_id, list);
      }
      const jobIds = Array.from(new Set(Array.from(appliedTo.values()).map((list) => list[0])));
      const { data: jobRows } = jobIds.length
        ? await supabase.from("mandates").select("id, role_title, client_name").in("id", jobIds)
        : { data: [] };
      const jobById = new Map(((jobRows ?? []) as { id: string; role_title: string; client_name: string }[]).map((j) => [j.id, j]));
      for (const [candidateId, list] of appliedTo) {
        const job = jobById.get(list[0]);
        if (job) sourceJobByCandidate[candidateId] = { mandate_id: job.id, role_title: job.role_title, client_name: job.client_name, more: list.length - 1 };
      }
    }
  }

  // Who on this page paid for a recruiter call, shown as a symbol by the name.
  const paidCalls = await loadPaidCalls(supabase, (candidates ?? []).map((c) => c.id as string));

  // Who has said they will reach out to someone on this page, and for which role.
  const claimerName = new Map((teamMembers ?? []).map((m) => [m.id, m.full_name || m.email]));
  const claimInfo = await loadClaimInfo(supabase, (candidates ?? []).map((c) => c.id as string), currentUser?.id, (uid) => claimerName.get(uid) ?? "A teammate").catch((): Record<string, ClaimInfo> => ({}));
  const claimsByCandidate: Record<string, RowClaims> = {};
  for (const [candidateId, info] of Object.entries(claimInfo)) {
    if (info.claims.length || info.unreachable) claimsByCandidate[candidateId] = { claims: info.claims, unreachable: info.unreachable };
  }

  // The last logged call for each person on this page.
  const lastCalls: Record<string, { at: string; outcome: string | null }> = {};
  if (candidateIds.length > 0) {
    const { data: callRows } = await supabase.from("call_log").select("candidate_id, outcome, created_at").in("candidate_id", candidateIds).order("created_at", { ascending: false });
    for (const r of (callRows ?? []) as { candidate_id: string; outcome: string | null; created_at: string }[]) {
      if (!lastCalls[r.candidate_id]) lastCalls[r.candidate_id] = { at: r.created_at, outcome: r.outcome };
    }
  }

  // recruiterName, openMandates, and teamMembers were all already resolved
  // in the initial parallel wave above (see currentProfileRes etc.).

  // id -> display name, for the "Added by" Source drill-down filter's
  // options/labels and its active-filter chip -- built once here since
  // it's the same recruiter list already fetched above for Owner.
  const practiceLabelById: Record<string, string> = Object.fromEntries(
    (allPracticesForFilter ?? []).map((p) => [p.id, p.name])
  );

  const teamMemberLabelById: Record<string, string> = Object.fromEntries(
    (teamMembers ?? []).map((m) => [m.id, m.full_name?.trim() || m.email])
  );

  // Single unfiltered scan of the candidates table covering both the
  // sub-domain filter dropdown and the status/origin stat tiles -- these
  // used to be two separate full-table round trips (one for sub_domain
  // alone, one for status/created_at/created_by) even though they're
  // reading the same rows; combining the column list into one query halves
  // the redundant traffic without changing any of the derived numbers.
  // allRows was already resolved in the initial parallel wave above.
  // Anything actually on a candidate record that ISN'T in the current
  // canonical taxonomy (pre-taxonomy-unification legacy values like "SaaS
  // Sales") still needs to stay filterable -- surfaced as a separate group
  // below the real taxonomy instead of silently disappearing.
  const legacySubDomains = (facets.sub_domains ?? []).filter((d) => !CANONICAL_PRIMARY_SPECIALIZATIONS.has(d)).sort();
  const legacySubDomainOptions = legacySubDomains.map((d) => encodeURIComponent(d));
  const legacySubDomainLabelByEncoded: Record<string, string> = Object.fromEntries(
    legacySubDomains.map((d) => [encodeURIComponent(d), d])
  );
  // current_location is free text typed by the candidate (no fixed taxonomy
  // like industry/language), so the filter options have to come from what's
  // actually on file rather than a hardcoded list -- same reasoning as
  // legacySubDomains above.
  //
  // The data has two coexisting formats for the same place -- "Hyderabad"
  // and "Hyderabad, Telangana" both appear, city always first -- so an
  // exact-match filter on the full string missed whichever variant wasn't
  // selected, and picking the "Hyderabad, Telangana" option specifically
  // silently broke the filter altogether: this page's multi-select filters
  // all encode selections as a comma-joined URL param (see
  // multi-select-filter.tsx), so a value that itself contains a comma gets
  // split back into two bogus tokens ("Hyderabad" and " Telangana") the
  // moment it round-trips through the URL, matching neither the "Hyderabad"
  // nor the "Hyderabad, Telangana" rows. Reported live: filtering to
  // Hyderabad + B2C Sales returned 2 candidates while a free-text prompt
  // search over the same data found 24, including "Hyderabad, Telangana"
  // profiles the location filter silently dropped.
  //
  // Fixed by reducing every option down to just the city (text before the
  // first comma, if any) so "Hyderabad" and "Hyderabad, Telangana" collapse
  // into one comma-free "Hyderabad" option -- no longer able to break the
  // comma-delimited URL encoding -- and matching it as a prefix (see the
  // .ilike("city%") filter below) so selecting "Hyderabad" still catches
  // both stored variants instead of only whichever one is an exact match.
  const locationOptions = [...(facets.locations ?? [])].sort();
  const statusCounts: Record<string, number> = facets.status_counts ?? {};
  const createdByCounts: Record<string, number> = facets.created_by_counts ?? {};
  // "New Additions" tracks ongoing organic inflow, so the one-time historical import is left out (counted in the database).
  const newToday = facets.new_today ?? 0;
  const newWTD = facets.new_wtd ?? 0;
  const newMTD = facets.new_mtd ?? 0;
  const newLastMonth = facets.new_last_month ?? 0;
  const recruiterAssessedCount = facets.assessed ?? 0;
  const totalCount = facets.total ?? 0;
  const quickApplyCount = createdByCounts["quick_apply"] ?? 0;
  // "Build Your Profile" covers both the current self_registration path and
  // the legacy candidate_self_signup value -- same UI-facing origin, just an
  // older created_by string from before the taxonomy settled.
  const jobPortalCount = (createdByCounts["self_registration"] ?? 0) + (createdByCounts["candidate_self_signup"] ?? 0);
  const recruiterAddedCount = createdByCounts["recruiter_created"] ?? 0;
  const bulkUploadCount = createdByCounts["bulk_resume_upload"] ?? 0;
  const zohoImportCount = createdByCounts["bulk_import"] ?? 0;
  const naukriExportCount = createdByCounts["naukri_export"] ?? 0;
  const otherOriginCount = Math.max(
    0,
    totalCount - (quickApplyCount + jobPortalCount + recruiterAddedCount + bulkUploadCount + zohoImportCount + naukriExportCount)
  );
  const incompleteCount = (statusCounts["awaiting_input"] ?? 0) + (statusCounts["lead"] ?? 0);

  // Pipeline progress (Submitted / Client Interview / Client Shortlisted /
  // Offer / Placed) now lives on candidate_mandate_links.stage, per mandate
  // -- not candidates.status, which Phase 1 narrowed to profile-lifecycle
  // values only. Counting "distinct candidates with at least one mandate at
  // this stage" here, same as the funnel/KPI tiles below read from it.
  // allStageLinks was already resolved in the initial parallel wave above.
  const stageCandidateSets: Record<string, Set<string>> = {};
  // "Placed" splits into Joined vs Offered-but-not-joined by whether a join
  // date has actually landed -- both are still stage="placed", so tracked
  // as their own distinct-candidate sets alongside stageCandidateSets.
  const joinedCandidates = new Set<string>();
  const offeredNotJoinedCandidates = new Set<string>();
  // The client-facing pipeline is a straight line -- reaching Client
  // Shortlisted means the candidate necessarily passed through Submitted
  // and Client Interview first. Recording a raw per-stage count (only the
  // *current* stage) makes earlier stages look empty the moment someone
  // advances, which reads as broken data rather than progress. Instead,
  // every link is forward-filled: whatever stage it's at (or, if rejected,
  // whatever stage it had reached right before rejection, via
  // rejected_from_stage) counts toward every earlier stage in this list too.
  const PIPELINE_ORDER = ["submitted", "client_interview", "client_shortlisted", "offer", "placed"] as const;
  (allStageLinks ?? []).forEach((l) => {
    if (!l.stage) return;
    if (!stageCandidateSets[l.stage]) stageCandidateSets[l.stage] = new Set();
    stageCandidateSets[l.stage].add(l.candidate_id);
    if (l.stage === "placed") {
      if (l.date_of_joining) joinedCandidates.add(l.candidate_id);
      else offeredNotJoinedCandidates.add(l.candidate_id);
    }
    // A candidate can also be moved off "placed" straight to "pulled_back"
    // once it's confirmed they aren't actually joining (see mandate-stage.ts)
    // -- still "offered/placed, then didn't join" in substance, just no
    // longer literally at the "placed" stage. There's no stored
    // "pulled_back_from_stage" (only rejected tracks that), so a
    // date_of_joining already on file is the signal that this pull-back
    // happened after an offer/placement was in motion, not an early
    // shortlist pull -- without this, a corrected record (like Yash Anand,
    // Finance Manager @ Kiwi) silently vanishes from this KPI instead of
    // being counted as exactly what it is.
    if (l.stage === "pulled_back" && l.date_of_joining) {
      offeredNotJoinedCandidates.add(l.candidate_id);
    }
    const reachedStage = l.stage === "rejected" ? l.rejected_from_stage : l.stage;
    const idx = PIPELINE_ORDER.indexOf(reachedStage as (typeof PIPELINE_ORDER)[number]);
    if (idx >= 0) {
      for (let i = 0; i <= idx; i++) {
        const s = PIPELINE_ORDER[i];
        if (!stageCandidateSets[s]) stageCandidateSets[s] = new Set();
        stageCandidateSets[s].add(l.candidate_id);
      }
    }
  });
  const stageCounts: Record<string, number> = {};
  MANDATE_STAGES.forEach((s) => {
    stageCounts[s] = stageCandidateSets[s]?.size ?? 0;
  });
  // Enriched rows for the "Offer & Joining" drilldown -- each tile used to
  // be a plain Link into the full Candidates list (filtered, but still a
  // full page navigation + reload of everything on this page). For a tile
  // that's usually 1-5 people, that's a lot of round trip for "who are
  // they" -- this feeds a same-page modal with name/client/role instead,
  // with the candidate name still linking through to the full profile for
  // anyone who wants more detail.
  type OfferJoiningRow = { candidateId: string; candidateName: string; roleTitle: string; clientName: string };
  const offerRows: OfferJoiningRow[] = [];
  const joinedRows: OfferJoiningRow[] = [];
  const offeredNotJoinedRows: OfferJoiningRow[] = [];
  (
    (offerJoiningDetailRes.data ?? []) as {
      candidate_id: string;
      mandate_id: string;
      stage: string;
      date_of_joining: string | null;
      candidates: { full_name: string } | null;
      mandates: { role_title: string; client_name: string } | null;
    }[]
  ).forEach((row) => {
    const candidateName = row.candidates?.full_name ?? "Unknown";
    const roleTitle = row.mandates?.role_title ?? "—";
    const clientName = row.mandates?.client_name ?? "—";
    const entry: OfferJoiningRow = { candidateId: row.candidate_id, candidateName, roleTitle, clientName };
    if (row.stage === "offer") {
      offerRows.push(entry);
    } else if (row.stage === "placed") {
      if (row.date_of_joining) joinedRows.push(entry);
      else offeredNotJoinedRows.push(entry);
    } else if (row.stage === "pulled_back" && row.date_of_joining) {
      // Mirrors offeredNotJoinedCandidates above -- pulled back after an
      // offer/placement was already in motion still belongs in this bucket.
      offeredNotJoinedRows.push(entry);
    }
  });

  function qs(overrides: Record<string, string | undefined>) {
    // Any filter change resets back to page 1 unless the override is
    // specifically a page-navigation link (which sets `page` itself) --
    // otherwise switching filters could silently land on a now out-of-range page.
    const merged: Record<string, string | undefined> = { ...params, page: undefined, ...overrides };
    // A work queue is its own list: choosing any other filter leaves it.
    if (!Object.keys(overrides).every((k) => k === "page" || k === "size" || k === "queue")) merged.queue = undefined;
    const sp = new URLSearchParams();
    Object.entries(merged).forEach(([k, v]) => {
      if (v) sp.set(k, v);
    });
    const s = sp.toString();
    return s ? `/candidates?${s}` : "/candidates";
  }

  // Renders one removable chip per selected value for a multi-select filter
  // field -- same "remove just this one value" pattern established for
  // sub_domain/role_level, generalized so every multi-select field can reuse
  // it instead of repeating the split/filter/join logic per field.
  function multiValueChips(
    field: string,
    label: string,
    opts?: { tone?: keyof typeof ACTIVE_FILTER_TONE_CLASSES; labels?: Record<string, string> }
  ) {
    const raw = params[field as keyof typeof params] as string | undefined;
    if (!raw) return null;
    return raw
      .split(",")
      .filter(Boolean)
      .map((v) => (
        <ActiveFilterChip
          key={`${field}-${v}`}
          tone={opts?.tone}
          href={qs({
            [field]: raw.split(",").filter((x) => x !== v).join(",") || undefined,
          })}
        >
          {label}: {opts?.labels?.[v] ?? v} ✕
        </ActiveFilterChip>
      ));
  }

  // Whether any filter (basic or advanced) is currently active, so the
  // "Clear all filters" control only shows up when there's actually
  // something to clear.
  const hasAnyFilter = Object.values(params).some((v) => Boolean(v));
  // Keying the <details> panel to the current filter set forces it to
  // remount (and therefore collapse back to closed, its default state)
  // whenever the URL's search params change -- including right after
  // "Clear all filters" navigates back to the bare /candidates route.
  const filtersKey = JSON.stringify(params);

  // The profile-group overview strip at the top of the page: counts by group, sub-group and the two
  // review tiles. A failure here must never stop the candidate list from loading.
  const groupOverviewRaw = groupOverviewRes?.data ?? null;
  const groupOverview = (groupOverviewRaw ?? null) as GroupOverview | null;
  const groupHref = (group?: string, subgroup?: string) => qs({ group, subgroup });
  const readinessRaw = readinessRes?.data ?? null;
  const readinessOverview = (readinessRaw ?? null) as ReadinessOverview | null;
  const headerCounts = (headerCountsRes?.data ?? null) as HeaderCounts | null;
  const coverageRaw = coverageRes?.data ?? null;
  const cvCoverage = (coverageRaw ?? null) as CvCoverage | null;
  const readinessHref = (ready?: string, missing?: string) => qs({ ready, missing });
  // The Top tier links start from a clean list. They used to keep whatever other filters were on (status, category, search,
  // pay range), so "3 top tier" opened an empty list whenever any of those happened to exclude the three people.
  const topHref = (top?: string) => (top ? `/candidates?top=${top}` : qs({ top: undefined, ready: undefined, missing: undefined, group: undefined, subgroup: undefined }));

  // The three Top tier counts come from one pass over the people (it used to be three separate passes).
  const [tierRes, noPayRes] = await Promise.all([
    supabase.rpc("top_tier_counts"),
    // Sales people with 3+ years whose current pay is missing: the ratio can't be worked out until we have it.
    supabase.from("candidates").select("id", { count: "exact", head: true }).in("profile_group", SALES_GROUPS).gte("total_experience_years", 3).or("current_fixed_ctc.is.null,current_fixed_ctc.eq.0"),
  ]);
  const tiers = ((tierRes.data ?? [])[0] ?? { top_n: 0, ask_n: 0, call_n: 0 }) as { top_n: number; ask_n: number; call_n: number };
  const topRes = { count: tiers.top_n };
  const askRes = { count: tiers.ask_n };
  const callRes = { count: tiers.call_n };

  return (
    <div className="mx-auto min-h-screen max-w-[1400px] bg-white dark:bg-slate-900 md:border-x md:border-slate-200/80 md:dark:border-slate-800">
      <div className="px-4 pt-3 pb-1"><CandidatesSubNav /></div>
      <div className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90 md:top-14">
        <QueueTabs supabase={supabase} userId={currentUser?.id} active={queue} total={totalCount} />
      </div>
      <div className="flex items-center gap-3 border-b border-slate-200/80 px-4 py-3.5 dark:border-slate-800">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal-50 text-[20px] font-semibold text-teal-700 dark:bg-teal-950/50 dark:text-teal-200">+</span>
        <Link href="/candidates/new" className="min-w-0 flex-1 truncate text-[18px] text-slate-500 hover:text-slate-700 dark:text-slate-400">Who are we adding?</Link>
        <div className="flex shrink-0 items-center gap-2">
          <TourTooltip
            tourKey="candidate_groups_v1"
            title="New: saved candidate groups"
            description="Select rows in the table below and choose 'Add to group' to build reusable segments -- e.g. all B2B AEs shortlisted for a client -- that you can revisit anytime from here."
          >
            <Link
              href="/candidates/groups"
              className="flex items-center gap-1.5 rounded-full px-3 py-2 text-[14px] font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <FolderKanban className="w-3.5 h-3.5" /> Groups
            </Link>
          </TourTooltip>
          <Link
            href="/candidates/bulk-upload"
            className="hidden items-center gap-1.5 rounded-full px-3 py-2 text-[14px] font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 sm:flex"
          >
            <Upload className="w-3.5 h-3.5" /> Bulk upload
          </Link>
          <Link
            href="/candidates/new"
            className="rounded-full bg-teal-600 px-5 py-2 text-[15px] font-bold text-white transition-colors hover:bg-teal-500"
          >
            Add person
          </Link>
        </div>
      </div>

      {/* Business-critical metrics only, laid out as clearly bordered
          compartments (a 12-col grid) rather than a flowing wall of pills --
          each box answers one question a recruiter/founder actually asks:
          how many candidates do we have and where from, how fast are we
          adding more, how much recruiter attention has landed, and where
          is everyone in the client pipeline right now. Fixed column spans
          (not flex-wrap) so the boxes line up into a real grid instead of
          drifting to whatever width their content happens to need. */}
      <div className="border-b border-slate-200/80 px-4 py-2.5 dark:border-slate-800">
        <SavedViews />
      </div>

      <details className="border-b border-slate-200/80 px-4 py-2.5 dark:border-slate-800" open={Boolean(params.top || params.group || params.ready || params.missing)}>
        <summary className="cursor-pointer text-[15px] text-slate-600 dark:text-slate-300">
          <span className="font-medium text-slate-900 dark:text-slate-100">Numbers and tiles</span> · {totalCount.toLocaleString("en-IN")} people · {topRes.count ?? 0} top tier
        </summary>
        <div className="mt-3">
      <TopTierCard topCount={topRes.count ?? 0} askCount={askRes.count ?? 0} callCount={callRes.count ?? 0} noPayCount={noPayRes.count ?? 0} active={params.top} hrefFor={topHref} founderCalls={isAdmin} />
      {groupOverview && <ProfileGroupsStrip overview={groupOverview} activeGroup={params.group} activeSubgroup={params.subgroup} hrefFor={groupHref} coverage={cvCoverage} />}
      {readinessOverview && <ReadinessStrip overview={readinessOverview} activeTier={params.ready} activeMissing={params.missing} hrefFor={readinessHref} />}

      <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-ros-lg p-4 mb-3 shadow-ros-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-12 gap-3 items-stretch">
          {/* Total Candidates -- same bordered-box grammar as the clusters
              below (via SECTION_CLASSES.neutral) so it reads as part of the
              same compartment system, just the widest one and visually
              anchored by the big number instead of a cluster title. */}
          <div className="sm:col-span-2 xl:col-span-4 rounded-lg border border-slate-200/70 dark:border-slate-700/70 bg-slate-50/40 dark:bg-slate-800/20 p-3">
            <div className="flex items-center gap-4 h-full">
              <div className="shrink-0">
                <p className="text-[30px] leading-none font-bold text-slate-900 dark:text-slate-100 tabular-nums tracking-tight">
                  {totalCount}
                </p>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-1.5 whitespace-nowrap">Total Candidates</p>
                {incompleteCount > 0 && (
                  <Link
                    href={qs({ incomplete: "1" })}
                    className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 mt-1.5 transition-colors duration-200 ease-ros"
                  >
                    <AlertTriangle className="w-3 h-3" /> {incompleteCount} haven&apos;t finished registering
                  </Link>
                )}
              </div>
              <div className="w-px self-stretch bg-slate-200/70 dark:bg-slate-700/70 shrink-0" />
              <div className="flex-1 flex flex-wrap gap-1.5">
                <MiniStat value={quickApplyCount} label="Job Apply" tone="info" href={qs({ origin: "quick_apply" })} />
                <MiniStat value={jobPortalCount} label="Profile Registrations" tone="accent" href={qs({ origin: "self_registration,candidate_self_signup" })} />
                <MiniStat value={bulkUploadCount} label="Bulk Uploads" tone="warning" href={qs({ origin: "bulk_resume_upload" })} />
                <MiniStat value={zohoImportCount} label="One-Time Upload (Zoho)" tone="neutral" href={qs({ origin: "bulk_import" })} />
                <MiniStat value={recruiterAddedCount} label="Recruiter Created" tone="success" href={qs({ origin: "recruiter_created" })} />
                <MiniStat value={naukriExportCount} label="Naukri Export" tone="warning" href={qs({ origin: "naukri_export" })} />
                {otherOriginCount > 0 && <MiniStat value={otherOriginCount} label="Other" tone="neutral" href={qs({ origin: "other" })} />}
              </div>
            </div>
          </div>

          <div className="sm:col-span-1 xl:col-span-2">
            <StatSection title="New Additions" tone="accent">
              <MiniStat value={newToday} label="Today" tone="accent" />
              <MiniStat value={newWTD} label="This Week" tone="accent" />
              <MiniStat value={newMTD} label="This Month" tone="accent" />
              <MiniStat value={newLastMonth} label="Last Month" tone="neutral" />
            </StatSection>
          </div>

          <div className="sm:col-span-1 xl:col-span-2">
            <StatSection title="Recruiter Activity" tone="info">
              <MiniStat
                value={recruiterAssessedCount}
                label="Recruiter Assessed"
                tone="info"
                title="Candidates with a saved recruiter assessment"
              />
            </StatSection>
          </div>

          <div className="sm:col-span-1 xl:col-span-2">
            <StatSection title="Client Pipeline Disposition" tone="success">
              <MiniStat value={stageCounts["submitted"] ?? 0} label="Submitted" tone="info" href={qs({ mandate_stage: "submitted" })} />
              <MiniStat value={stageCounts["client_interview"] ?? 0} label="Client Interview" tone="accent" href={qs({ mandate_stage: "client_interview" })} />
              <MiniStat value={stageCounts["client_shortlisted"] ?? 0} label="Client Shortlisted" tone="success" href={qs({ mandate_stage: "client_shortlisted" })} />
              <MiniStat value={stageCounts["rejected"] ?? 0} label="Client Rejected" tone="danger" href={qs({ mandate_stage: "rejected" })} />
            </StatSection>
          </div>

          <div className="sm:col-span-1 xl:col-span-2">
            <StatSection title="Offer & Joining" tone="warning">
              <OfferJoiningDrilldown offerRows={offerRows} joinedRows={joinedRows} offeredNotJoinedRows={offeredNotJoinedRows} />
            </StatSection>
          </div>
        </div>
      </div>

        </div>
      </details>

      <form className="border-b border-slate-200/80 px-4 py-3 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2 mb-1">
          <input
            name="q"
            defaultValue={params.q}
            placeholder="Search by name, email, employer, or candidate # ..."
            className="flex-1 min-w-[220px] rounded-full border border-transparent bg-slate-100 dark:bg-slate-800 px-4 py-2 text-[15px] focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-1 focus:ring-teal-500 focus:border-teal-500"
          />
          {params.category && <input type="hidden" name="category" value={params.category} />}
          {params.status && <input type="hidden" name="status" value={params.status} />}
          {params.location && <input type="hidden" name="location" value={params.location} />}
          {params.secondary_domain && <input type="hidden" name="secondary_domain" value={params.secondary_domain} />}
          {params.current_industry && <input type="hidden" name="current_industry" value={params.current_industry} />}
          {params.previous_industry && <input type="hidden" name="previous_industry" value={params.previous_industry} />}
          {params.origin && <input type="hidden" name="origin" value={params.origin} />}
          {params.incomplete && <input type="hidden" name="incomplete" value={params.incomplete} />}
          {params.rating && <input type="hidden" name="rating" value={params.rating} />}
          {params.from && <input type="hidden" name="from" value={params.from} />}
          {params.to && <input type="hidden" name="to" value={params.to} />}
          {params.recruiter && <input type="hidden" name="recruiter" value={params.recruiter} />}
          {params.placed_only && <input type="hidden" name="placed_only" value={params.placed_only} />}
          {params.language && <input type="hidden" name="language" value={params.language} />}
          {params.b2b_motion && <input type="hidden" name="b2b_motion" value={params.b2b_motion} />}
          {params.b2c_motion && <input type="hidden" name="b2c_motion" value={params.b2c_motion} />}
          {params.source_channel && <input type="hidden" name="source_channel" value={params.source_channel} />}
          {params.owner && <input type="hidden" name="owner" value={params.owner} />}
          <button
            type="submit"
            className="rounded-full bg-teal-600 hover:bg-teal-500 text-white text-[14px] font-bold px-4 py-2"
          >
            Search
          </button>
          <button
            type="submit"
            formAction="/candidates/search"
            title="Describe who you need in your own words, for example: B2B SaaS in Delhi, under 30 lakh, can join in 30 days"
            className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[14px] font-medium text-teal-700 hover:bg-teal-50 dark:text-teal-300 dark:hover:bg-teal-950/30"
          >
            <Sparkles className="h-3.5 w-3.5" /> Describe it
          </button>
        </div>

        <CandidatesFilterBar
          counts={headerCounts}
          owner={params.owner}
          group={params.group}
          incomplete={!!params.incomplete}
          rating={params.rating}
          ready={params.ready}
          hrefFor={qs}
        />
        <div className="flex items-center gap-2.5 flex-wrap mt-2">
          {multiValueChips("status", "Status", { labels: STATUS_LABEL })}
          {multiValueChips("mandate_stage", "Pipeline stage", { tone: "success", labels: FUNDING_LABEL })}
          {params.sub_domain &&
            params.sub_domain.split(",").filter(Boolean).map((v) => (
              <ActiveFilterChip
                key={`sub_domain-${v}`}
                href={qs({
                  sub_domain:
                    params.sub_domain!.split(",").filter((x) => x !== v).join(",") || undefined,
                })}
              >
                {/* v may be a URI-component-encoded legacy value (see
                    legacySubDomainOptions above) -- decode for display,
                    canonical values pass through unchanged. */}
                Specialization: {legacySubDomainLabelByEncoded[v] ?? v} ✕
              </ActiveFilterChip>
            ))}
          {params.role_level &&
            params.role_level.split(",").filter(Boolean).map((v) => (
              <ActiveFilterChip
                key={`role_level-${v}`}
                href={qs({
                  role_level:
                    params.role_level!.split(",").filter((x) => x !== v).join(",") || undefined,
                })}
              >
                Role level: {v} ✕
              </ActiveFilterChip>
            ))}
          {multiValueChips("location", "Current location")}
          {multiValueChips("secondary_domain", "Secondary domain")}
          {multiValueChips("practice", "Practice", { tone: "accent", labels: practiceLabelById })}
          {multiValueChips("funding", "Funding stage", { tone: "success", labels: STAGE_LABEL })}
          {multiValueChips("current_industry", "Current industry", { tone: "success" })}
          {multiValueChips("previous_industry", "Previous industry")}
          {multiValueChips("origin", "Source", { tone: "warning", labels: ORIGIN_LABEL })}
          {multiValueChips("source_recruiter", "Added by", { tone: "warning", labels: teamMemberLabelById })}
          {multiValueChips("source_channel", "Source Channel", { tone: "warning" })}
          {multiValueChips("language", "Language")}
          {multiValueChips("b2b_motion", "B2B Motion")}
          {multiValueChips("b2c_motion", "B2C Motion")}
          {multiValueChips("notice_period", "Days to join")}
          {multiValueChips("employment_status", "Employment status")}
          {multiValueChips("highest_qualification", "Qualification")}
          {multiValueChips("work_mode", "Work mode")}
          {multiValueChips("recommendation", "Recommendation")}
          {multiValueChips("job_stability", "Job stability")}
          {multiValueChips("relocation_verified", "Relocation verified")}
          {(params.from || params.to) && (
            <ActiveFilterChip href={qs({ from: undefined, to: undefined })}>
              Added: {params.from ?? "…"} → {params.to ?? "…"} ✕
            </ActiveFilterChip>
          )}
          {params.recruiter && (
            <ActiveFilterChip href={qs({ recruiter: undefined, placed_only: undefined })}>
              {params.placed_only ? "Placed by" : "Linked by"} {recruiterName ?? "recruiter"} ✕
            </ActiveFilterChip>
          )}

          {hasAnyFilter && (
            <Link
              href="/candidates"
              className="text-[13px] font-medium px-3 py-1 rounded-full text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all duration-200 ease-ros"
            >
              Clear all filters
            </Link>
          )}

          <details key={filtersKey} className="ml-auto group">
            <summary className="list-none flex items-center gap-1 text-[13px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 cursor-pointer px-2 py-1">
              <SlidersHorizontal className="w-3 h-3" /> More filters
            </summary>
            <div className="flex flex-col gap-4 mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap gap-x-8 gap-y-4">
                <FilterGroup title="Profile & Specialization">
                  <FilterField label="Current location">
                    <MultiSelectFilter
                      name="location"
                      label="Current location"
                      defaultValue={params.location}
                      options={locationOptions}
                    />
                  </FilterField>
                  <FilterField label="Primary Specialization">
                    <MultiSelectFilter
                      name="sub_domain"
                      label="Primary Specialization"
                      defaultValue={params.sub_domain}
                      groups={[
                        ...PRIMARY_SPECIALIZATION_GROUPS,
                        ...(legacySubDomainOptions.length > 0
                          ? [{ group: "Other / legacy values", options: legacySubDomainOptions }]
                          : []),
                      ]}
                      labels={legacySubDomainLabelByEncoded}
                    />
                  </FilterField>
                  <FilterField label="Secondary specialization">
                    <MultiSelectFilter
                      name="secondary_domain"
                      label="Secondary specialization"
                      defaultValue={params.secondary_domain}
                      groups={secondarySpecializationGroups()}
                    />
                  </FilterField>
                  <FilterField label="Practice">
                    <MultiSelectFilter
                      name="practice"
                      label="Practice"
                      defaultValue={params.practice}
                      groups={PRACTICE_GROUP_LABEL_ORDER.map((g) => ({
                        group: g.label,
                        options: (allPracticesForFilter ?? []).filter((p) => p.group_name === g.value).map((p) => p.id),
                      })).filter((g) => g.options.length > 0)}
                      labels={practiceLabelById}
                    />
                  </FilterField>
                  <FilterField label="Funding stage (current or last company)">
                    <MultiSelectFilter
                      name="funding"
                      label="Funding stage"
                      defaultValue={params.funding}
                      options={FUNDING_FILTER_OPTIONS}
                      labels={FUNDING_LABEL}
                    />
                    {isAdmin && (
                      <Link href="/candidates/companies" className="mt-1 block text-[12px] font-medium text-teal-700 hover:underline dark:text-teal-300">
                        Label companies →
                      </Link>
                    )}
                  </FilterField>
                  <FilterField label="Current industry">
                    <MultiSelectFilter
                      name="current_industry"
                      label="Current industry"
                      defaultValue={params.current_industry}
                      options={[...industryOptions]}
                    />
                  </FilterField>
                  <FilterField label="Previous industry">
                    <MultiSelectFilter
                      name="previous_industry"
                      label="Previous industry"
                      defaultValue={params.previous_industry}
                      options={[...industryOptions]}
                    />
                  </FilterField>
                  <FilterField label="Languages known">
                    <MultiSelectFilter
                      name="language"
                      label="Languages known"
                      defaultValue={params.language}
                      options={[...languageOptions]}
                    />
                  </FilterField>
                  <FilterField label="B2B Sales Motion">
                    <MultiSelectFilter
                      name="b2b_motion"
                      label="B2B Sales Motion"
                      defaultValue={params.b2b_motion}
                      options={[...b2bSalesMotionTypeOptions]}
                    />
                  </FilterField>
                  <FilterField label="B2C Sales Motion">
                    <MultiSelectFilter
                      name="b2c_motion"
                      label="B2C Sales Motion"
                      defaultValue={params.b2c_motion}
                      options={[...b2cSalesMotionOptions]}
                    />
                  </FilterField>
                </FilterGroup>

                <FilterGroup title="Compensation & Availability">
                  <FilterField label="Min fixed CTC (L)">
                    <input name="min_ctc" type="number" defaultValue={params.min_ctc} className="w-20 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[13px]" />
                  </FilterField>
                  <FilterField label="Max fixed CTC (L)">
                    <input name="max_ctc" type="number" defaultValue={params.max_ctc} className="w-20 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[13px]" />
                  </FilterField>
                  <FilterField label="Min experience">
                    <input name="min_exp" type="number" defaultValue={params.min_exp} className="w-20 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[13px]" />
                  </FilterField>
                  <FilterField label="Days to join">
                    <MultiSelectFilter
                      name="notice_period"
                      label="Days to join"
                      defaultValue={params.notice_period}
                      options={[...NOTICE_PERIODS]}
                    />
                  </FilterField>
                  <FilterField label="Employment status">
                    <MultiSelectFilter
                      name="employment_status"
                      label="Employment status"
                      defaultValue={params.employment_status}
                      options={[...employmentStatusOptions]}
                    />
                  </FilterField>
                  <FilterField label="Highest qualification">
                    <MultiSelectFilter
                      name="highest_qualification"
                      label="Highest qualification"
                      defaultValue={params.highest_qualification}
                      options={[...QUALIFICATION_OPTIONS]}
                    />
                  </FilterField>
                  <FilterField label="Work mode">
                    <MultiSelectFilter
                      name="work_mode"
                      label="Work mode"
                      defaultValue={params.work_mode}
                      options={[...workModeOptions]}
                    />
                  </FilterField>
                  <FilterField label="Open to relocation">
                    <select
                      name="open_to_relocation"
                      defaultValue={params.open_to_relocation ?? ""}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[13px]"
                    >
                      <option value="">Any</option>
                      <option value="Yes">Yes</option>
                      <option value="No">No</option>
                    </select>
                  </FilterField>
                  <FilterField label="Role level">
                    <MultiSelectFilter
                      name="role_level"
                      label="Role level"
                      defaultValue={params.role_level}
                      options={[...roleLevelOptions]}
                    />
                  </FilterField>
                  <FilterField label="Role type">
                    <select
                      name="role_type"
                      defaultValue={params.role_type ?? ""}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[13px]"
                    >
                      <option value="">Any</option>
                      {ROLE_TYPE_FILTER_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </FilterField>
                </FilterGroup>
              </div>

              <div className="flex flex-wrap gap-x-8 gap-y-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                <FilterGroup title="Pipeline & Source">
                  <FilterField label="Status">
                    <MultiSelectFilter
                      name="status"
                      label="Status"
                      defaultValue={params.status}
                      options={Object.keys(STATUS_LABEL)}
                      labels={STATUS_LABEL}
                    />
                  </FilterField>
                  <FilterField label="Pipeline stage">
                    <MultiSelectFilter
                      name="mandate_stage"
                      label="Pipeline stage"
                      defaultValue={params.mandate_stage}
                      options={[...MANDATE_STAGES]}
                      labels={STAGE_LABEL}
                    />
                  </FilterField>
                  <FilterField label="Source">
                    <MultiSelectFilter
                      name="origin"
                      label="Source"
                      defaultValue={params.origin}
                      options={Object.keys(ORIGIN_LABEL)}
                      labels={ORIGIN_LABEL}
                    />
                  </FilterField>
                  {/* Drill-down under Source -- which recruiter/staff member
                      actually created the record (candidates.created_by_user).
                      Only meaningful for the recruiter-driven Source values
                      (Recruiter Created / Bulk CV Upload / LinkedIn Chrome
                      Extension / LinkedIn Manual Sourcing) -- self-service
                      candidates simply have no created_by_user, so picking a
                      recruiter here naturally excludes them without needing
                      to force Source to be selected first. Kept as its own
                      independent filter (combines with Source via AND) rather
                      than a JS-conditional nested control, matching every
                      other filter on this page. */}
                  <FilterField label="Added by (recruiter)">
                    <MultiSelectFilter
                      name="source_recruiter"
                      label="Added by (recruiter)"
                      defaultValue={params.source_recruiter}
                      options={(teamMembers ?? []).map((m) => m.id)}
                      labels={teamMemberLabelById}
                    />
                  </FilterField>
                  <FilterField label="Source channel">
                    <MultiSelectFilter
                      name="source_channel"
                      label="Source channel"
                      defaultValue={params.source_channel}
                      options={[...SOURCE_CHANNEL_OPTIONS]}
                    />
                  </FilterField>
                  <FilterField label="Recruiter recommendation">
                    <MultiSelectFilter
                      name="recommendation"
                      label="Recruiter recommendation"
                      defaultValue={params.recommendation}
                      options={[...RECOMMENDATIONS]}
                    />
                  </FilterField>
                </FilterGroup>

                <FilterGroup title="Assessment scores">
                  <FilterField label="Job stability">
                    <MultiSelectFilter
                      name="job_stability"
                      label="Job stability"
                      defaultValue={params.job_stability}
                      options={[...JOB_STABILITY_OPTIONS]}
                    />
                  </FilterField>
                  <FilterField label="Relocation — verified">
                    <MultiSelectFilter
                      name="relocation_verified"
                      label="Relocation — verified"
                      defaultValue={params.relocation_verified}
                      options={[...RELOCATION_VERIFIED_OPTIONS]}
                    />
                  </FilterField>
                  <FilterField label="Min communication score">
                    <select
                      name="min_communication"
                      defaultValue={params.min_communication ?? ""}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[13px]"
                    >
                      <option value="">Any</option>
                      {SCORE_OPTIONS.map((n) => (
                        <option key={n} value={n}>
                          {n}+
                        </option>
                      ))}
                    </select>
                  </FilterField>
                  <FilterField label="Min confidence score">
                    <select
                      name="min_confidence"
                      defaultValue={params.min_confidence ?? ""}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[13px]"
                    >
                      <option value="">Any</option>
                      {SCORE_OPTIONS.map((n) => (
                        <option key={n} value={n}>
                          {n}+
                        </option>
                      ))}
                    </select>
                  </FilterField>
                  <FilterField label="Min coachability score">
                    <select
                      name="min_coachability"
                      defaultValue={params.min_coachability ?? ""}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[13px]"
                    >
                      <option value="">Any</option>
                      {SCORE_OPTIONS.map((n) => (
                        <option key={n} value={n}>
                          {n}+
                        </option>
                      ))}
                    </select>
                  </FilterField>
                </FilterGroup>
              </div>

              <div className="flex items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button type="submit" className="rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[13px] font-medium px-3 py-1.5">
                  Apply
                </button>
                {hasAnyFilter && (
                  <Link
                    href="/candidates"
                    className="text-[13px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 px-3 py-1.5"
                  >
                    Clear all filters
                  </Link>
                )}
              </div>
            </div>
          </details>
        </div>
      </form>

      {error && (
        <p className="px-4 text-sm text-red-600 mb-4">Error loading candidates: {error.message}</p>
      )}

      <CandidatesTable
        candidates={candidatesWithResumeUrls as never}
        openMandates={openMandates ?? []}
        teamMembers={teamMembers ?? []}
        mandateLinksByCandidate={mandateLinksByCandidate}
        sourceJobByCandidate={sourceJobByCandidate}
        poolTiers={poolTiers}
        voiceIds={voiceIds}
        paidCalls={paidCalls}
        claimsByCandidate={claimsByCandidate}
        lastCalls={lastCalls}
        callWhy={callWhy}
        queue={queue}
        totalCount={totalFiltered}
        rangeStart={rangeStart}
        rangeEnd={rangeEnd}
        isAdmin={isAdmin}
      />

      <p className="flex flex-wrap items-center gap-1.5 px-4 py-4 text-[14px] text-slate-500 dark:text-slate-400">
        Rows per page
        {PAGE_SIZES.map((n) => (
          <Link key={n} href={qs({ size: n === DEFAULT_PAGE_SIZE ? undefined : String(n) })} className={`rounded-full px-2.5 py-0.5 font-medium ${n === PAGE_SIZE ? "bg-teal-50 text-teal-800 ring-1 ring-teal-200 dark:bg-teal-950/40 dark:text-teal-200 dark:ring-teal-800" : "border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"}`}>
            {n}
          </Link>
        ))}
        <span className="text-slate-400">Fewer rows load faster.</span>
      </p>

      {totalPages > 1 && (
        <div className="flex items-center justify-between px-4 pb-6">
          <p className="text-[14px] text-slate-500 dark:text-slate-400">
            Page {pageNum} of {totalPages}
          </p>
          <div className="flex items-center gap-1.5">
            <Link
              href={qs({ page: pageNum > 1 ? String(pageNum - 1) : undefined })}
              aria-disabled={pageNum <= 1}
              className={`text-[13px] font-medium px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 ${
                pageNum <= 1
                  ? "pointer-events-none opacity-40 text-slate-400"
                  : "text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              ← Prev
            </Link>
            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter((p) => p === 1 || p === totalPages || Math.abs(p - pageNum) <= 2)
              .reduce<(number | "ellipsis")[]>((acc, p, i, arr) => {
                if (i > 0 && p - (arr[i - 1] as number) > 1) acc.push("ellipsis");
                acc.push(p);
                return acc;
              }, [])
              .map((p, i) =>
                p === "ellipsis" ? (
                  <span key={`e${i}`} className="text-[13px] text-slate-400 px-1">
                    …
                  </span>
                ) : (
                  <Link
                    key={p}
                    href={qs({ page: p === 1 ? undefined : String(p) })}
                    className={`text-[13px] font-medium w-8 h-8 flex items-center justify-center rounded-lg ${
                      p === pageNum
                        ? "bg-teal-600 text-white"
                        : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    }`}
                  >
                    {p}
                  </Link>
                )
              )}
            <Link
              href={qs({ page: pageNum < totalPages ? String(pageNum + 1) : undefined })}
              aria-disabled={pageNum >= totalPages}
              className={`text-[13px] font-medium px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 ${
                pageNum >= totalPages
                  ? "pointer-events-none opacity-40 text-slate-400"
                  : "text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              Next →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
