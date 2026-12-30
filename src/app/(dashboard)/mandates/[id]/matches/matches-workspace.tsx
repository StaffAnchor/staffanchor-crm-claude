"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { BasisTag, ConfirmPanel, overlayCheck, useConfirmations } from "@/components/requirement-confirm";
import { ProfileRatingBadge, useProfileRatings } from "@/components/profile-rating";
import { matchTier, summarizeMustHaves, type EvidenceBasis } from "@/lib/requirement-confirmations";
import {
  Sparkles,
  Loader2,
  Check,
  X,
  HelpCircle,
  UserPlus,
  ChevronDown,
  ChevronUp,
  Info,
  AlertTriangle,
} from "lucide-react";

type RequirementStatus = "met" | "not_met" | "unclear";
type RequirementCheck = { requirement: string; status: RequirementStatus; evidence: string; basis?: EvidenceBasis | null };

type ScoreBreakdown = {
  must_haves_fit: number;
  good_to_haves_fit: number;
  experience_fit: number;
  domain_relevance: number;
  notes: string;
};

type CandidateMatch = {
  candidate_id: string;
  full_name: string;
  score: number;
  score_breakdown: ScoreBreakdown | null;
  outcome_adjusted_score: number | null;
  embedding_similarity: number | null;
  reason: string;
  must_haves: RequirementCheck[];
  good_to_haves: RequirementCheck[];
  meets_all_must_haves: boolean;
  stability_score: number | null;
  has_ai_summary: boolean;
  current_job_title: string | null;
  current_employer: string | null;
  current_location: string | null;
  total_experience_years: number | null;
  expected_fixed_ctc: number | null;
  notice_period: string | null;
  pay_check?: string | null;
};

// Cached auto_match_results on the mandate may still be in the pre-upgrade
// shape until the next match run overwrites it -- normalize defensively so
// an old cached blob never crashes this page, it just renders as "no
// breakdown yet, re-run".
function normalizeCachedMatches(raw: unknown): CandidateMatch[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((m) => {
    const row = m as Record<string, unknown>;
    const isChecks = (arr: unknown): arr is RequirementCheck[] =>
      Array.isArray(arr) && arr.every((x) => x && typeof x === "object" && "status" in (x as object));
    const breakdown =
      row.score_breakdown && typeof row.score_breakdown === "object"
        ? (row.score_breakdown as ScoreBreakdown)
        : null;
    return {
      candidate_id: String(row.candidate_id ?? ""),
      full_name: String(row.full_name ?? "Unknown"),
      score: typeof row.score === "number" ? row.score : 0,
      score_breakdown: breakdown,
      outcome_adjusted_score: typeof row.outcome_adjusted_score === "number" ? row.outcome_adjusted_score : null,
      embedding_similarity: typeof row.embedding_similarity === "number" ? row.embedding_similarity : null,
      reason: String(row.reason ?? ""),
      must_haves: isChecks(row.must_haves) ? row.must_haves : [],
      good_to_haves: isChecks(row.good_to_haves) ? row.good_to_haves : [],
      // Older cached auto_match_results predate this field -- derive it
      // from the must_haves checks themselves rather than defaulting to
      // true/false blindly, so a stale cache still filters correctly.
      meets_all_must_haves:
        typeof row.meets_all_must_haves === "boolean"
          ? row.meets_all_must_haves
          : isChecks(row.must_haves)
            ? row.must_haves.length === 0 || row.must_haves.every((c) => c.status === "met")
            : true,
      stability_score: typeof row.stability_score === "number" ? row.stability_score : null,
      has_ai_summary: !!row.has_ai_summary,
      current_job_title: typeof row.current_job_title === "string" ? row.current_job_title : null,
      current_employer: typeof row.current_employer === "string" ? row.current_employer : null,
      current_location: typeof row.current_location === "string" ? row.current_location : null,
      total_experience_years: typeof row.total_experience_years === "number" ? row.total_experience_years : null,
      expected_fixed_ctc: typeof row.expected_fixed_ctc === "number" ? row.expected_fixed_ctc : null,
      notice_period: typeof row.notice_period === "string" ? row.notice_period : null,
      pay_check: typeof row.pay_check === "string" ? row.pay_check : null,
    };
  });
}

function scoreColor(score: number) {
  if (score >= 75) return "text-emerald-700 bg-emerald-50";
  if (score >= 50) return "text-amber-700 bg-amber-50";
  return "text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800";
}

function matchCountColor(met: number, total: number) {
  if (total === 0) return "text-slate-500 bg-slate-100 dark:bg-slate-800";
  if (met === total) return "text-emerald-700 bg-emerald-50";
  if (met === 0) return "text-red-700 bg-red-50";
  return "text-amber-700 bg-amber-50";
}

// A quick "is this candidate new or have we had them for a while" signal --
// requested so a recruiter scanning matches doesn't have to open each
// profile just to tell a fresh registrant from someone who's been sitting
// in the pool for months.
function registeredLabel(iso: string): { text: string; isNew: boolean } {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / (1000 * 60 * 60 * 24));
  const dateStr = new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
  const relative = days <= 0 ? "today" : days === 1 ? "1 day ago" : days < 30 ? `${days} days ago` : dateStr;
  return { text: `Registered ${relative}`, isNew: days <= 14 };
}

function registerLabelClass(iso: string): string {
  return registeredLabel(iso).isNew ? "font-medium text-emerald-600" : "";
}

function stabilityLabel(score: number): { label: string; tone: string } {
  if (score >= 71) return { label: "Stable", tone: "text-emerald-700 bg-emerald-50" };
  if (score >= 36) return { label: "Some Movement", tone: "text-amber-700 bg-amber-50" };
  return { label: "Frequent Job-Hopper", tone: "text-red-700 bg-red-50" };
}

function StatusChip({ check, active, onClick }: { check: RequirementCheck; active: boolean; onClick: () => void }) {
  const tone =
    check.status === "met"
      ? "bg-emerald-50 text-emerald-700"
      : check.status === "not_met"
        ? "bg-red-50 text-red-700"
        : "bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-200";
  const Icon = check.status === "met" ? Check : check.status === "not_met" ? X : HelpCircle;
  return (
    <button
      type="button"
      onClick={onClick}
      title={check.evidence || "Not mentioned in profile or resume — confirm on call"}
      className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs ${tone} ${active ? "ring-2 ring-teal-400" : "hover:ring-1 hover:ring-current"}`}
    >
      <Icon className="w-3 h-3 shrink-0" /> {check.requirement}
      {check.basis === "inferred" && <span className="italic opacity-70">(inferred)</span>}
      {check.basis === "confirmed" && <span className="font-semibold opacity-80">(confirmed)</span>}
      {check.status === "unclear" && <span className="opacity-70">· to confirm</span>}
    </button>
  );
}

function ScoreBreakdownBar({ label, value }: { label: string; value: number }) {
  const barColor = value >= 75 ? "bg-emerald-500" : value >= 50 ? "bg-amber-500" : "bg-red-400";
  return (
    <div>
      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-0.5">
        <span>{label}</span>
        <span className="tabular-nums">{value}</span>
      </div>
      <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
        <div className={`h-full rounded-full ${barColor}`} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </div>
    </div>
  );
}

type ProactiveMatchRow = { id: string; candidate_id: string; match: unknown; created_at: string };

export default function MatchesWorkspace({
  mandateId,
  mustHaves,
  goodToHaves,
  initialMatches,
  initialComputedAt,
  proactiveMatches: initialProactiveMatches,
  linkedCandidateIds: initialLinkedCandidateIds,
}: {
  mandateId: string;
  mustHaves: string[];
  goodToHaves: string[];
  initialMatches?: unknown;
  initialComputedAt?: string | null;
  proactiveMatches?: ProactiveMatchRow[];
  // Candidates already linked to this mandate's pipeline -- lets the
  // "linked to this mandate only" filter work without a round trip, and
  // powers the "In pipeline" badge on every match card.
  linkedCandidateIds?: string[];
}) {
  const router = useRouter();
  const supabase = createClient();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [matches, setMatches] = useState<CandidateMatch[] | null>(
    initialMatches ? normalizeCachedMatches(initialMatches) : null
  );
  const [scanned, setScanned] = useState(0);
  const [overBudgetLeftOut, setOverBudgetLeftOut] = useState(0);
  const [atClientLeftOut, setAtClientLeftOut] = useState(0);
  const [computedAt, setComputedAt] = useState<string | null>(initialComputedAt ?? null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [scoreOpen, setScoreOpen] = useState<Set<string>>(new Set());
  const [addedIds, setAddedIds] = useState<Set<string>>(new Set());
  const [addingId, setAddingId] = useState<string | null>(null);
  const [calibration, setCalibration] = useState<{ positive: number; negative: number } | null>(null);
  const [extraCriteria, setExtraCriteria] = useState("");
  const [lastRunUsedExtraCriteria, setLastRunUsedExtraCriteria] = useState(false);
  const [fullMatchesOnly, setFullMatchesOnly] = useState(false);
  const confirmations = useConfirmations(mandateId);
  const ratings = useProfileRatings();
  const [showWeakProfiles, setShowWeakProfiles] = useState(false);
  // Which requirement's detail panel is open: "<candidate>::<must|good>::<index>".
  const [activeCheck, setActiveCheck] = useState<string | null>(null);
  const [linkedOnly, setLinkedOnly] = useState(false);
  const linkedIdSet = useMemo(() => new Set(initialLinkedCandidateIds ?? []), [initialLinkedCandidateIds]);
  const [registeredAt, setRegisteredAt] = useState<Record<string, string>>({});
  // "deterministic" (default, zero AI cost -- computed from each
  // candidate's already-cached skill inventory/talent micro-index/practice
  // tags/embedding similarity) vs "ai" (Gemini/Groq/Mistral judgment call,
  // only ever run on-demand via "Get AI Read", scoped to the finalists
  // already shown so it stays a small, cheap call instead of re-scanning
  // the whole pool). Unset until the first run completes.
  const [matchMethod, setMatchMethod] = useState<"deterministic" | "ai" | null>(null);
  const [aiReadLoading, setAiReadLoading] = useState(false);

  // The recruiter's call-confirmed answers always override the AI's read.
  const viewMatches = useMemo(
    () =>
      matches?.map((m) => ({
        ...m,
        must_haves: m.must_haves.map((c) => overlayCheck(c, m.candidate_id, confirmations.map, "match")),
        good_to_haves: m.good_to_haves.map((c) => overlayCheck(c, m.candidate_id, confirmations.map, "match")),
      })) ?? null,
    [matches, confirmations.map]
  );

  const sortedMatches = useMemo(() => {
    if (!viewMatches) return null;
    const sorted = [...viewMatches].sort((a, b) => {
      // All confirmed, then "nothing contradicted but some to confirm", then contradicted.
      if (matchTier(a.must_haves) !== matchTier(b.must_haves)) return matchTier(a.must_haves) - matchTier(b.must_haves);
      const metA = a.must_haves.filter((c) => c.status === "met").length;
      const metB = b.must_haves.filter((c) => c.status === "met").length;
      if (metB !== metA) return metB - metA;
      return (b.outcome_adjusted_score ?? b.score) - (a.outcome_adjusted_score ?? a.score);
    });
    // Candidates the team has marked as weak profiles stay out of the list unless asked for.
    const visible = showWeakProfiles ? sorted : sorted.filter((m) => ratings.get(m.candidate_id)?.rating !== "weak");
    const fullOnly = fullMatchesOnly ? visible.filter((m) => summarizeMustHaves(m.must_haves).meetsAll) : visible;
    return linkedOnly ? fullOnly.filter((m) => linkedIdSet.has(m.candidate_id)) : fullOnly;
  }, [viewMatches, fullMatchesOnly, linkedOnly, linkedIdSet, showWeakProfiles, ratings]);
  const hiddenWeakCount = useMemo(
    () => (viewMatches ?? []).filter((m) => ratings.get(m.candidate_id)?.rating === "weak").length,
    [viewMatches, ratings]
  );

  async function runMatch(useExtraCriteria: boolean) {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/mandate-match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mandateId,
          extraCriteria: useExtraCriteria ? extraCriteria : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Matching failed.");
      } else {
        setMatches(json.matches ?? []);
        setScanned(json.scanned ?? 0);
        setOverBudgetLeftOut(json.leftOut?.overBudget ?? 0);
        setAtClientLeftOut(json.leftOut?.atClient ?? 0);
        setComputedAt(new Date().toISOString());
        setCalibration(json.calibration ?? null);
        setLastRunUsedExtraCriteria(useExtraCriteria && extraCriteria.trim().length > 0);
        setMatchMethod(json.matchMethod === "ai" ? "ai" : "deterministic");
      }
    } catch {
      setError("Matching failed. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  // On-demand AI judgment pass -- deliberately scoped to exactly the
  // candidates already showing (the instant deterministic pass already did
  // the pool-narrowing for free), so this is one bounded Gemini call for a
  // handful of finalists, not a full-pool re-scan. Replaces the displayed
  // scores/reasons/must-have verdicts with the AI's nuanced read; never
  // overwrites the mandate's shared cached auto_match_results (the route
  // only caches full-pool, no-override runs).
  async function runAiRead() {
    if (!sortedMatches || sortedMatches.length === 0) return;
    setAiReadLoading(true);
    setError("");
    try {
      const res = await fetch("/api/mandate-match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mandateId,
          mode: "ai",
          candidateIdsOverride: sortedMatches.map((m) => m.candidate_id),
          includeAlreadyLinked: true,
          scoreAllProvided: true,
          maxResults: sortedMatches.length,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "AI Read failed.");
      } else {
        setMatches(json.matches ?? []);
        setScanned(json.scanned ?? 0);
        setOverBudgetLeftOut(json.leftOut?.overBudget ?? 0);
        setAtClientLeftOut(json.leftOut?.atClient ?? 0);
        setComputedAt(new Date().toISOString());
        setCalibration(json.calibration ?? null);
        setMatchMethod("ai");
      }
    } catch {
      setError("AI Read failed. Please try again.");
    } finally {
      setAiReadLoading(false);
    }
  }

  function toggleExpanded(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleScoreOpen(id: string) {
    setScoreOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // Snapshots the match's score/breakdown/embedding-similarity onto the
  // candidate_mandate_links row at the moment it's created -- this is the
  // only point where "what did the system think of this candidate" and
  // "what actually happened to them on this mandate" can be tied together
  // later by the outcome-reweight-sweep cron. source distinguishes a
  // recruiter-initiated standard/ad-hoc search from a proactive-matcher hit.
  async function addToPipeline(match: CandidateMatch, source: "gemini_stage2" | "proactive_matcher") {
    const candidateId = match.candidate_id;
    setAddingId(candidateId);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const { error } = await supabase.from("candidate_mandate_links").insert({
      candidate_id: candidateId,
      mandate_id: mandateId,
      added_by: user?.id ?? null,
      match_score: match.score,
      match_score_breakdown: match.score_breakdown,
      match_embedding_similarity: match.embedding_similarity,
      match_source: source,
      matched_at: new Date().toISOString(),
    });
    setAddingId(null);
    if (!error) {
      setAddedIds((prev) => new Set(prev).add(candidateId));
      router.refresh();
    }
  }

  const [proactiveMatches, setProactiveMatches] = useState<(ProactiveMatchRow & { parsed: CandidateMatch })[]>(
    (initialProactiveMatches ?? [])
      .map((row) => {
        const parsed = normalizeCachedMatches([row.match])[0];
        return parsed ? { ...row, parsed } : null;
      })
      .filter((r): r is ProactiveMatchRow & { parsed: CandidateMatch } => r !== null)
  );
  const [dismissingProactiveId, setDismissingProactiveId] = useState<string | null>(null);

  // Registration date per candidate -- fetched separately since neither the
  // cached auto_match_results nor mandate_proactive_matches rows carry it.
  // Batched by whatever candidate_ids are currently showing (main matches +
  // "new since you last looked"), and only re-fetched for ids not already
  // in hand, so re-running the match doesn't re-query candidates already seen.
  useEffect(() => {
    const ids = new Set<string>();
    for (const m of matches ?? []) ids.add(m.candidate_id);
    for (const { parsed } of proactiveMatches) ids.add(parsed.candidate_id);
    const missing = Array.from(ids).filter((id) => !(id in registeredAt));
    if (missing.length === 0) return;
    (async () => {
      const { data } = await supabase.from("candidates").select("id, created_at").in("id", missing);
      if (!data) return;
      setRegisteredAt((prev) => {
        const next = { ...prev };
        for (const row of data) next[row.id] = row.created_at;
        return next;
      });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matches, proactiveMatches]);

  async function dismissProactiveMatch(rowId: string) {
    setDismissingProactiveId(rowId);
    const { error } = await supabase.from("mandate_proactive_matches").delete().eq("id", rowId);
    setDismissingProactiveId(null);
    if (!error) {
      setProactiveMatches((prev) => prev.filter((r) => r.id !== rowId));
    }
  }

  return (
    <div className="mt-4">
      {proactiveMatches.length > 0 && (
        <div className="bg-teal-50 dark:bg-teal-950/20 border border-teal-200 dark:border-teal-800 rounded-xl p-4 mb-4">
          <h2 className="text-[14px] font-semibold text-teal-900 dark:text-teal-200 flex items-center gap-1.5 mb-2">
            <Sparkles className="w-3.5 h-3.5" /> New since you last looked ({proactiveMatches.length})
          </h2>
          <p className="text-xs text-teal-700/80 dark:text-teal-300/70 mb-3">
            Candidates the system flagged as strong prospects for this mandate as soon as they registered/updated
            their profile — evaluated automatically, no one had to click "Find matches".
          </p>
          <div className="space-y-2">
            {proactiveMatches.map(({ id: rowId, parsed: m }) => (
              <div
                key={rowId}
                className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 rounded-lg border border-teal-100 dark:border-teal-900 px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Link
                      target="_blank" rel="noopener noreferrer" href={`/candidates/${m.candidate_id}?mandateId=${mandateId}`}
                      className="text-[14px] font-medium text-slate-900 dark:text-slate-100 hover:text-teal-600 truncate"
                    >
                      {m.full_name}
                    </Link>
                    <span className={`text-xs font-semibold px-1.5 py-0.5 rounded ${scoreColor(m.score)}`}>
                      {m.score}
                    </span>
                    {linkedIdSet.has(m.candidate_id) && (
                      <span className="inline-flex items-center text-xs font-medium px-1.5 py-0.5 rounded bg-teal-50 text-teal-700">
                        In pipeline
                      </span>
                    )}
                  </div>
                  <p className="text-[13px] text-slate-600 dark:text-slate-400 truncate">{m.reason}</p>
                  {registeredAt[m.candidate_id] && (
                    <p className={`text-xs mt-0.5 ${registerLabelClass(registeredAt[m.candidate_id]) || "text-slate-400"}`}>
                      {registeredLabel(registeredAt[m.candidate_id]).text}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => addToPipeline(m, "proactive_matcher")}
                    disabled={addedIds.has(m.candidate_id) || addingId === m.candidate_id}
                    className="flex items-center gap-1 rounded-lg border border-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-[13px] px-2.5 py-1.5 disabled:opacity-50"
                  >
                    {addedIds.has(m.candidate_id) ? (
                      <Check className="w-3 h-3 text-emerald-600" />
                    ) : (
                      <UserPlus className="w-3 h-3" />
                    )}
                    {addedIds.has(m.candidate_id) ? "Added" : "Add"}
                  </button>
                  <button
                    onClick={() => dismissProactiveMatch(rowId)}
                    disabled={dismissingProactiveId === rowId}
                    className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-50"
                    title="Dismiss"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-1 space-y-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">Mandate must-haves</h2>
          {mustHaves.length === 0 ? (
            <p className="text-[13px] text-slate-400">No must-haves defined on this mandate yet.</p>
          ) : (
            <ul className="space-y-1 text-[14px] text-slate-700 dark:text-slate-300 list-disc list-inside">
              {mustHaves.map((mh, i) => (
                <li key={i}>{mh}</li>
              ))}
            </ul>
          )}
          {goodToHaves.length > 0 && (
            <>
              <h3 className="text-[13px] font-semibold text-slate-500 dark:text-slate-400 mt-3 mb-1">
                Good to haves
              </h3>
              <ul className="space-y-1 text-[14px] text-slate-700 dark:text-slate-300 list-disc list-inside">
                {goodToHaves.map((gh, i) => (
                  <li key={i}>{gh}</li>
                ))}
              </ul>
            </>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-teal-500" /> Ad hoc search
          </h2>
          <p className="text-[13px] text-slate-400 mb-2">
            Add extra requirements for this search only — they won&apos;t change the mandate&apos;s saved JD.
            E.g. &quot;Punjabi language is must, 5-9 years experience mandatory, B2C Sales mandatory&quot;.
          </p>
          <textarea
            value={extraCriteria}
            onChange={(e) => setExtraCriteria(e.target.value)}
            rows={4}
            placeholder="Type one or more extra mandatory criteria..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-[14px] resize-none focus:outline-none focus:ring-1 focus:ring-teal-500"
          />
          <button
            onClick={() => runMatch(true)}
            disabled={loading || extraCriteria.trim().length === 0}
            className="w-full mt-2 flex items-center justify-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[14px] font-medium py-2 disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Searching...
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" /> Search with extra criteria
              </>
            )}
          </button>
        </div>
      </div>

      <div className="lg:col-span-2">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-1 gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Matched candidates</h2>
            <div className="flex items-center gap-3 shrink-0">
              {matches && matches.length > 0 && (
                <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={fullMatchesOnly}
                    onChange={(e) => setFullMatchesOnly(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Fully confirmed must-haves only
                </label>
              )}
              {matches && hiddenWeakCount > 0 && (
                <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 cursor-pointer select-none">
                  <input type="checkbox" checked={showWeakProfiles} onChange={(e) => setShowWeakProfiles(e.target.checked)} className="rounded border-slate-300" />
                  Show weak profiles ({hiddenWeakCount})
                </label>
              )}
              {matches && matches.length > 0 && linkedIdSet.size > 0 && (
                <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={linkedOnly}
                    onChange={(e) => setLinkedOnly(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Linked to this mandate only
                </label>
              )}
              <button
                onClick={() => runMatch(false)}
                disabled={loading}
                className="text-[13px] text-teal-600 hover:underline disabled:opacity-50"
              >
                {loading ? "Scanning..." : "Re-run instant match"}
              </button>
              {sortedMatches && sortedMatches.length > 0 && (
                <button
                  onClick={runAiRead}
                  disabled={aiReadLoading || loading}
                  title="Ask AI to re-judge exactly these candidates against the mandate's must-haves -- for nuanced/ad-hoc calls the instant match can't confidently make"
                  className="flex items-center gap-1 text-[13px] font-medium text-teal-700 hover:underline disabled:opacity-50"
                >
                  {aiReadLoading ? (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin" /> Reading...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3 h-3" /> Get AI Read
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {sortedMatches && (
            <p className="text-xs text-slate-400 mb-3">
              {scanned > 0
                ? `${sortedMatches.length} suggested of ${scanned} candidates scanned`
                : `${sortedMatches.length} suggested${computedAt ? ` — computed ${new Date(computedAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}` : ""}`}
              {sortedMatches.length > 0 && (() => {
                const all = sortedMatches.filter((x) => x.meets_all_must_haves).length;
                const call = sortedMatches.filter((x) => !x.meets_all_must_haves && x.must_haves.every((c) => c.status !== "not_met")).length;
                return (
                  <span className="ml-1.5 text-slate-500">
                    · {all} meet every must-have{call > 0 ? `, ${call} need a call to confirm` : ""}
                  </span>
                );
              })()}
              {overBudgetLeftOut > 0 && <span className="ml-1.5 text-slate-500">· {overBudgetLeftOut} left out as over budget</span>}
              {atClientLeftOut > 0 && <span className="ml-1.5 text-slate-500">· {atClientLeftOut} left out as they work at the client</span>}
              {matchMethod && (
                <span className={`ml-1.5 ${matchMethod === "ai" ? "text-teal-500" : "text-slate-400"}`}>
                  · {matchMethod === "ai" ? "AI-judged" : "instant match, no AI call"}
                </span>
              )}
              {lastRunUsedExtraCriteria && (
                <span className="ml-1.5 text-teal-500">· includes your ad hoc criteria (not saved to the mandate)</span>
              )}
              {calibration && calibration.positive + calibration.negative > 0 && (
                <span className="ml-1.5 text-teal-500">
                  · calibrated on {calibration.positive + calibration.negative} past decision
                  {calibration.positive + calibration.negative === 1 ? "" : "s"}
                </span>
              )}
            </p>
          )}

          {error && <p className="text-[13px] text-red-600 mb-2">{error}</p>}

          {!sortedMatches && !loading && (
            <button
              onClick={() => runMatch(false)}
              className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[14px] font-medium py-2"
            >
              <Sparkles className="w-3.5 h-3.5" /> Find matches
            </button>
          )}

          {sortedMatches && sortedMatches.length === 0 && (
            <p className="text-[13px] text-slate-400 py-6 text-center">
              {linkedOnly
                ? "None of the candidates already linked to this mandate are in the current match list. Uncheck the filter to see the full pool."
                : fullMatchesOnly
                  ? "No candidates have every must-have confirmed yet. Uncheck the filter to see the ones still to confirm."
                  : "No strong matches found in the current candidate pool for this mandate."}
            </p>
          )}

          <div className="space-y-2 max-h-[42rem] overflow-y-auto">
            {sortedMatches?.map((m) => {
              const isOpen = expanded.has(m.candidate_id);
              const isScoreOpen = scoreOpen.has(m.candidate_id);
              const added = addedIds.has(m.candidate_id);
              const metCount = m.must_haves.filter((c) => c.status === "met").length;
              const totalCount = m.must_haves.length;
              const stability = m.stability_score != null ? stabilityLabel(m.stability_score) : null;
              const facts = [
                m.current_job_title && m.current_employer ? `${m.current_job_title} at ${m.current_employer}` : m.current_job_title,
                m.total_experience_years != null ? `${m.total_experience_years} yrs exp` : null,
                m.current_location,
                m.expected_fixed_ctc != null ? `${m.expected_fixed_ctc}L expected` : null,
                m.notice_period,
              ].filter(Boolean);
              return (
                <div key={m.candidate_id} className="border border-slate-200 dark:border-slate-700 rounded-lg p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Link
                          target="_blank" rel="noopener noreferrer" href={`/candidates/${m.candidate_id}?mandateId=${mandateId}`}
                          className="text-[14px] font-medium text-slate-900 dark:text-slate-100 hover:text-teal-600 truncate"
                        >
                          {m.full_name}
                        </Link>
                        <ProfileRatingBadge row={ratings.get(m.candidate_id)} />
                        <button
                          onClick={() => toggleScoreOpen(m.candidate_id)}
                          title="Click to see how this score was calculated"
                          className={`inline-flex items-center gap-0.5 text-xs font-semibold px-1.5 py-0.5 rounded hover:ring-1 hover:ring-current ${scoreColor(m.score)}`}
                        >
                          {m.score} <Info className="w-2.5 h-2.5" />
                        </button>
                        {totalCount > 0 && (
                          <span
                            className={`text-xs font-semibold px-1.5 py-0.5 rounded ${matchCountColor(metCount, totalCount)}`}
                          >
                            {metCount}/{totalCount} must-haves
                          </span>
                        )}
                        {(() => {
                          const sum = summarizeMustHaves(m.must_haves);
                          if (sum.notMet > 0)
                            return <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-red-50 text-red-700">{sum.notMet} contradicted</span>;
                          if (sum.toConfirm > 0)
                            return <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-amber-50 text-amber-800">Worth a call · {sum.toConfirm} to confirm</span>;
                          return null;
                        })()}
                        {stability && (
                          <span className={`text-xs font-medium px-1.5 py-0.5 rounded ${stability.tone}`}>
                            {stability.label}
                          </span>
                        )}
                        {!m.has_ai_summary && (
                          <Link
                            target="_blank" rel="noopener noreferrer" href={`/candidates/${m.candidate_id}?mandateId=${mandateId}`}
                            className="inline-flex items-center gap-0.5 text-xs font-medium px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 hover:bg-amber-100"
                            title="Open the profile to generate one"
                          >
                            <AlertTriangle className="w-2.5 h-2.5" /> Summary not generated yet
                          </Link>
                        )}
                        {linkedIdSet.has(m.candidate_id) && (
                          <span className="inline-flex items-center text-xs font-medium px-1.5 py-0.5 rounded bg-teal-50 text-teal-700">
                            In pipeline
                          </span>
                        )}
                      </div>
                      {(facts.length > 0 || registeredAt[m.candidate_id]) && (
                        <p className="text-xs text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1">
                          {facts.length > 0 && <span>{facts.join(" · ")}</span>}
                          {facts.length > 0 && registeredAt[m.candidate_id] && <span>·</span>}
                          {registeredAt[m.candidate_id] && (
                            <span className={registerLabelClass(registeredAt[m.candidate_id])}>
                              {registeredLabel(registeredAt[m.candidate_id]).text}
                            </span>
                          )}
                        </p>
                      )}
                      {m.pay_check && <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">{m.pay_check}</p>}
                      <p className="text-[13px] text-slate-600 dark:text-slate-400 mt-0.5">{m.reason}</p>

                      {isScoreOpen && m.score_breakdown && (
                        <div className="mt-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 space-y-1.5">
                          <ScoreBreakdownBar label="Must-haves fit (50%)" value={m.score_breakdown.must_haves_fit} />
                          <ScoreBreakdownBar label="Good-to-haves fit (10%)" value={m.score_breakdown.good_to_haves_fit} />
                          <ScoreBreakdownBar label="Experience fit (20%)" value={m.score_breakdown.experience_fit} />
                          <ScoreBreakdownBar label="Domain relevance (20%)" value={m.score_breakdown.domain_relevance} />
                          {m.score_breakdown.notes && (
                            <p className="text-xs text-slate-500 dark:text-slate-400 italic pt-1">
                              {m.score_breakdown.notes}
                            </p>
                          )}
                        </div>
                      )}
                      {isScoreOpen && !m.score_breakdown && (
                        <p className="mt-2 text-xs text-slate-400 italic">
                          No breakdown available for this match yet — re-run the match to get one.
                        </p>
                      )}
                    </div>
                    <button
                      onClick={() => toggleExpanded(m.candidate_id)}
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0"
                    >
                      {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  {isOpen && (
                    <div className="mt-2.5 space-y-2">
                      {m.must_haves.length > 0 && (
                        <div>
                          <p className="text-xs font-medium text-slate-400 uppercase tracking-wide mb-1">
                            Must haves
                          </p>
                          <div className="flex flex-wrap gap-1">
                            {m.must_haves.map((check, i) => (
                              <StatusChip
                                key={i}
                                check={check}
                                active={activeCheck === `${m.candidate_id}::must::${i}`}
                                onClick={() => setActiveCheck((cur) => (cur === `${m.candidate_id}::must::${i}` ? null : `${m.candidate_id}::must::${i}`))}
                              />
                            ))}
                          </div>
                        </div>
                      )}
                      {m.good_to_haves.length > 0 && (
                        <div>
                          <p className="text-xs font-medium text-slate-400 uppercase tracking-wide mb-1">
                            Good to haves
                          </p>
                          <div className="flex flex-wrap gap-1">
                            {m.good_to_haves.map((check, i) => (
                              <StatusChip
                                key={i}
                                check={check}
                                active={activeCheck === `${m.candidate_id}::good::${i}`}
                                onClick={() => setActiveCheck((cur) => (cur === `${m.candidate_id}::good::${i}` ? null : `${m.candidate_id}::good::${i}`))}
                              />
                            ))}
                          </div>
                        </div>
                      )}
                      {(() => {
                        const list = activeCheck?.startsWith(`${m.candidate_id}::`) ? activeCheck.split("::") : null;
                        const check = list ? (list[1] === "must" ? m.must_haves : m.good_to_haves)[Number(list[2])] : null;
                        return check ? (
                          <ConfirmPanel
                            key={activeCheck}
                            candidateId={m.candidate_id}
                            requirement={check.requirement}
                            evidence={check.evidence}
                            basis={check.basis}
                            confirmations={confirmations}
                          />
                        ) : null;
                      })()}
                      {m.must_haves.some((c) => c.status === "unclear") ? (
                        <p className="text-xs text-slate-400 italic">
                          Amber items weren&apos;t mentioned in the profile or resume. They&apos;re questions for the call, not
                          rejections. Click one to record the answer.
                        </p>
                      ) : (
                        <p className="text-xs text-slate-400 italic">Click any requirement to see where it came from or record a call answer.</p>
                      )}
                      <p className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                        Labels: <BasisTag basis="stated" /> <BasisTag basis="inferred" /> <BasisTag basis="confirmed" />
                      </p>
                    </div>
                  )}

                  <button
                    onClick={() => addToPipeline(m, "gemini_stage2")}
                    disabled={added || addingId === m.candidate_id}
                    className="w-full mt-2 flex items-center justify-center gap-1 rounded-lg border border-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-[13px] py-1.5 disabled:opacity-50"
                  >
                    {added ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" /> Added to pipeline
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-3 h-3" /> {addingId === m.candidate_id ? "Adding..." : "Add to pipeline"}
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}
