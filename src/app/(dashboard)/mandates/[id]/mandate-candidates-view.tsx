"use client";

import { useEffect, useMemo, useState } from "react";
import type { AiCallInfo } from "@/lib/voice/ai-call-info";
import { isYourTurn, wasAsked, wasAssigned } from "@/lib/needs-ok";
import { stageLook } from "@/lib/stage-look";
import Link from "next/link";
import { ArrowUpDown, ChevronDown, SlidersHorizontal, Sparkles, UploadCloud } from "lucide-react";
import type { MandateCandidateRow } from "./candidate-row";
import type { Reviewer } from "@/lib/needs-ok";
import NeedsOkSwitch from "./needs-ok-switch";
import { PIPELINE_FILTER_EVENT } from "./applied-recent-button";
import MandateCandidatesCards, { type PipelineSort } from "./mandate-candidates-cards";
import type { PaidCall } from "@/lib/paid-calls";
import type { MandateScreeningContext } from "./mandate-screening-panel";
import type { ApplicationAnswer } from "./application-answers-quick-view";
import { STAGES } from "@/lib/mandate-stage";
import type { ClaimInfo } from "@/lib/claims";
import { isRecruiterDrivenSource, sourceChannelLabel } from "@/lib/candidate-source-label";

// Thin toggle wrapper -- Cards is the default (profile card per candidate); Board and Table are one click away (Board matches the reference
// ATS screenshot the user liked). Both views now share the same bulk
// selection + actions (shortlist, email JD, email to client, add-to-group,
// reject/remove) via MandateBulkActionsBar, so the full mandateContext
// (including clientContacts/clientResources) is passed to both.
export default function MandateCandidatesView({
  initialStage,
  recentApplicantIds = [],
  rows,
  mandateContext,
  teamMembers = [],
  applicationAnswersByCandidate = {},
  resumeSignedUrlByCandidate = {},
  voiceByCandidate = {},
  waVoiceByCandidate = {},
  aiCallByCandidate = {},
  savedCallByCandidate = {},
  claimsByCandidate = {},
  paidByCandidate = {},
  callBackByCandidate = {},
  isAdmin = false,
  initialPerson,
  needsOk = false,
  reviewers = [],
  recruiters = [],
  staff = {},
  roleReviewer = null,
  viewerId = null,
}: {
  // Opened from an approval notice: the person to show.
  initialPerson?: string;
  needsOk?: boolean;
  reviewers?: Reviewer[];
  recruiters?: Reviewer[];
  staff?: Record<string, string>;
  roleReviewer?: string | null;
  viewerId?: string | null;
  // Opened from Today with ?stage=shortlisted and similar, so the list lands
  // on the right pile instead of all 149 rows.
  initialStage?: string;
  // People who applied to this role in the last 48 hours (still in its pipeline); the button at the top of the role shows them.
  recentApplicantIds?: string[];
  rows: MandateCandidateRow[];
  mandateContext: MandateScreeningContext & { [key: string]: unknown };
  // Owner visibility (who this candidate belongs to) + admin-only
  // reassignment, threaded down to both Board and Table views.
  teamMembers?: { id: string; full_name: string | null; email: string }[];
  isAdmin?: boolean;
  // Per-candidate Application Question answers for this mandate, so a
  // hover on the candidate's name can quick-view them without navigating.
  applicationAnswersByCandidate?: Record<string, ApplicationAnswer[]>;
  // Per-candidate resume signed URL (1hr expiry, batch-generated server
  // side), so a "Preview resume" action can open right from the row
  // without navigating to the candidate's profile page.
  resumeSignedUrlByCandidate?: Record<string, string>;
  // Per-candidate voice note added when they applied (signed audio link plus an English transcript).
  voiceByCandidate?: Record<string, { url: string; seconds: number | null; transcript: string | null; at: string; thisRole: boolean; role: string | null }>;
  waVoiceByCandidate?: Record<string, { id: string; at: string; count: number }>;
  aiCallByCandidate?: Record<string, AiCallInfo>;
  savedCallByCandidate?: Record<string, string>;
  // Per-candidate open "Flag for call" request (if any), so the flag button
  // can render a persistent "Flagged to X" state instead of always
  // reverting to the static "Flag for call" label.
  claimsByCandidate?: Record<string, ClaimInfo>;
  paidByCandidate?: Record<string, PaidCall>;
  callBackByCandidate?: Record<string, string>;
  flaggedCallByCandidate?: Record<string, { flagId: string; recruiterId: string; recruiterName: string; round: string | null }>;
}) {
  // "all" plus every pipeline stage -- lets a recruiter narrow either view
  // down to, say, just "client_interview" instead of scrolling/scanning the
  // full pipeline. Board already visually groups by stage as columns, but
  // this still lets it hide every other column when you only care about one.
  // People still in play are what a recruiter works every day, so the list opens on those. "All" and each stage, including
  // Rejected, are one click away. A link with ?stage=… still opens that stage.
  const [stageFilter, setStageFilter] = useState<string>(
    initialStage && initialStage !== "" ? initialStage : rows.some((r) => !["rejected", "pulled_back"].includes(r.stage)) ? "active" : "all"
  );

  useEffect(() => {
    const on = (e: Event) => {
      const v = (e as CustomEvent<string>).detail;
      if (v === "applied48") setStageFilter(v);
    };
    window.addEventListener(PIPELINE_FILTER_EVENT, on);
    return () => window.removeEventListener(PIPELINE_FILTER_EVENT, on);
  }, []);
  const recentSet = useMemo(() => new Set(recentApplicantIds), [recentApplicantIds]);

  const newCount = useMemo(() => rows.filter((r) => !r.viewed_at && ["sourced", "screened"].includes(r.stage)).length, [rows]);

  const stageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of rows) counts[r.stage] = (counts[r.stage] ?? 0) + 1;
    return counts;
  }, [rows]);

  // Same Source -> "Added by (recruiter)" drill-down as the main Candidates
  // page filter panel (see candidate-source-label.ts). Options are scoped
  // to whichever stage tab is active, same as the stage pills' own counts,
  // so a recruiter looking at just "Rejected" only sees sources that
  // actually appear there. All client-side, no server round trip needed --
  // a single mandate's pipeline is small enough that `rows` already has
  // everything.
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [recruiterFilter, setRecruiterFilter] = useState<string>("all");

  const me = useMemo(() => ({ id: viewerId, isAdmin, isReviewer: isAdmin || reviewers.some((r) => r.id === viewerId) }), [viewerId, isAdmin, reviewers]);
  const stageFilteredRows = useMemo(
    () =>
      stageFilter === "all"
        ? rows
        : stageFilter === "applied48"
          ? rows.filter((r) => recentSet.has(r.candidate.id))
        : stageFilter === "yourturn"
          ? rows.filter((r) => isYourTurn(r, me))
          : stageFilter === "reviews"
          ? rows.filter(wasAsked)
          : stageFilter === "assigned"
          ? rows.filter(wasAssigned)
          : stageFilter === "active"
          ? rows.filter((r) => !["rejected", "pulled_back"].includes(r.stage))
          : rows.filter((r) => r.stage === stageFilter),
    [rows, stageFilter, me, recentSet]
  );

  const sourceOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of stageFilteredRows) {
      const cb = r.candidate.created_by;
      if (!cb || map.has(cb)) continue;
      map.set(cb, sourceChannelLabel(cb, r.candidate.source ?? null));
    }
    return Array.from(map.entries());
  }, [stageFilteredRows]);

  const sourceFilteredRows = useMemo(
    () => (sourceFilter === "all" ? stageFilteredRows : stageFilteredRows.filter((r) => r.candidate.created_by === sourceFilter)),
    [stageFilteredRows, sourceFilter]
  );

  // Only recruiter-driven candidates (manual add / bulk upload / LinkedIn
  // extension / LinkedIn sourcing) have a meaningful created_by_user --
  // self-service candidates simply have none, so this naturally stays
  // empty (and the control hides) unless at least one such candidate is
  // in view.
  const recruiterOptions = useMemo(() => {
    const ids = new Set<string>();
    for (const r of sourceFilteredRows) {
      if (isRecruiterDrivenSource(r.candidate.created_by) && r.candidate.created_by_user) {
        ids.add(r.candidate.created_by_user);
      }
    }
    return Array.from(ids).map((id) => {
      const m = teamMembers.find((tm) => tm.id === id);
      return { id, label: m?.full_name?.trim() || m?.email || "Unknown" };
    });
  }, [sourceFilteredRows, teamMembers]);

  const addedByRows = useMemo(
    () => (recruiterFilter === "all" ? sourceFilteredRows : sourceFilteredRows.filter((r) => r.candidate.created_by_user === recruiterFilter)),
    [sourceFilteredRows, recruiterFilter]
  );

  // Who has been in touch: nobody yet, not me yet, mine to follow up, or someone else is on it.
  const [touchFilter, setTouchFilter] = useState<string>("all");
  const touchCounts = useMemo(() => {
    const n = { nobody: 0, byme: 0, byothers: 0, claimed: 0 };
    for (const r of addedByRows) {
      const c = claimsByCandidate[r.candidate.id];
      if (!c?.touchedByAnyone && !c?.claims.length) n.nobody++;
      if (c?.touchedByMe) n.byme++;
      if (c?.touchedByOthers) n.byothers++;
      if (c?.claims.length) n.claimed++;
    }
    return n;
  }, [addedByRows, claimsByCandidate]);
  const filteredRows = useMemo(() => {
    if (touchFilter === "all") return addedByRows;
    return addedByRows.filter((r) => {
      const c = claimsByCandidate[r.candidate.id];
      if (touchFilter === "nobody") return !c?.touchedByAnyone && !c?.claims.length;
      if (touchFilter === "byme") return !!c?.touchedByMe;
      if (touchFilter === "byothers") return !!c?.touchedByOthers;
      if (touchFilter === "claimed") return !!c?.claims.length;
      return true;
    });
  }, [addedByRows, touchFilter, claimsByCandidate]);

  // The order of the list. Remembered in this browser, so someone who works newest first does not pick it every time.
  const [sort, setSort] = useState<PipelineSort>("next");
  const [showFilters, setShowFilters] = useState(false);
  const activeFilters = [touchFilter, sourceFilter, recruiterFilter].filter((v) => v !== "all").length;
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("pipeline-order");
      // Read after mount: the server has no access to this browser's choice.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (saved === "fit" || saved === "new" || saved === "old") setSort(saved);
    } catch {}
  }, []);
  const pickSort = (next: PipelineSort) => {
    setSort(next);
    try {
      window.localStorage.setItem("pipeline-order", next);
    } catch {}
  };

  const activeCount = rows.filter((r) => !["rejected", "pulled_back"].includes(r.stage)).length;

  const stageChip = (value: string, label: string, n: number, stage: string | null) => {
    const on = stageFilter === value;
    const look = stage ? stageLook(stage) : null;
    return (
      <button
        key={value}
        type="button"
        aria-pressed={on}
        onClick={() => setStageFilter(value)}
        className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold transition-colors ${on ? (look?.solid ?? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900") : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}
      >
        {look && !on && <span className={`h-2 w-2 rounded-full ${look.dot}`} aria-hidden />}
        {label} <span className={`tabular-nums ${on ? "" : "font-medium text-slate-400"}`}>{n}</span>
      </button>
    );
  };
  const teamChip = (view: string, label: string, n: number) => {
    const on = stageFilter === view;
    if (!n && !on) return null;
    const urgent = view === "yourturn";
    return (
      <button
        key={view}
        type="button"
        aria-pressed={on}
        onClick={() => setStageFilter(on ? "active" : view)}
        className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold ${on ? "bg-teal-600 text-white" : urgent ? "bg-amber-400 text-slate-900 hover:bg-amber-500" : "border border-dashed border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"}`}
      >
        {label} <span className="tabular-nums">{n}</span>
        {on && <span aria-hidden>×</span>}
      </button>
    );
  };

  const pipelineView = (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-1.5 gap-y-2">
      {/* Where people are: one colour per stage. The stages add up to Active; Active and the closed ones add up to All. */}
      <div role="group" aria-label="Stages" className="flex flex-wrap items-center gap-0.5">
        {stageChip("active", "Active", activeCount, null)}
        {STAGES.filter((s) => !["rejected", "pulled_back"].includes(s) && (stageCounts[s] || s === stageFilter)).map((s) => stageChip(s, stageLook(s).label, stageCounts[s] ?? 0, s))}
        <span className="mx-1 h-4 w-px shrink-0 bg-slate-300 dark:bg-slate-600" aria-hidden />
        {STAGES.filter((s) => ["rejected", "pulled_back"].includes(s) && (stageCounts[s] || s === stageFilter)).map((s) => stageChip(s, stageLook(s).label, stageCounts[s] ?? 0, s))}
        {stageChip("all", "All", rows.length, null)}
      </div>
        {stageFilter === "applied48" && <span className="ml-1.5">{teamChip("applied48", "Applied in the last 48 hours", stageFilteredRows.length)}</span>}
        {(rows.some((r) => r.ok_thread?.length) || stageFilter === "yourturn") && (
          <div role="group" aria-label="Team" className="flex flex-wrap items-center gap-1.5">
            <span className="mx-1 h-4 w-px shrink-0 bg-slate-300 dark:bg-slate-600" aria-hidden />
            {teamChip("yourturn", "Your turn", rows.filter((r) => isYourTurn(r, me)).length)}
            {teamChip("assigned", me.isReviewer ? "Assigned by me" : "Assigned to me", rows.filter(wasAssigned).length)}
            {teamChip("reviews", me.isReviewer ? "Asked for my OK" : "I asked for OK", rows.filter(wasAsked).length)}
          </div>
        )}
        <div className="ml-auto [&>div]:mb-0">
      <NeedsOkSwitch
        mandateId={mandateContext.mandateId}
        on={needsOk}
        isAdmin={isAdmin}
        reviewers={reviewers}
        reviewerId={roleReviewer}
        unsent={rows.filter((r) => r.stage === "shortlisted" && !r.in_shortlist && !r.ok_status).length}
      />
        </div>
      </div>

      <MandateCandidatesCards
        key={`${stageFilter}-${sourceFilter}-${recruiterFilter}-${touchFilter}`}
        rows={filteredRows}
        sort={sort}
        toolbar={
          <>
            <span className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 focus-within:ring-2 focus-within:ring-teal-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800" title={`Sorted: ${({ next: "next action", fit: "best fit", new: "newest first", old: "oldest first" } as Record<string, string>)[sort]}. Newest and oldest go by the day the person applied or was added to this role`}>
              <ArrowUpDown className="h-4 w-4" aria-hidden />
              {sort !== "next" && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-teal-600" aria-hidden />}
              <select value={sort} onChange={(e) => pickSort(e.target.value as PipelineSort)} aria-label="Sort the list" className="absolute inset-0 w-full cursor-pointer opacity-0">
                <option value="next">Next action</option>
                <option value="fit">Best fit</option>
                <option value="new">Newest first</option>
                <option value="old">Oldest first</option>
              </select>
            </span>
            <button type="button" aria-expanded={showFilters} aria-label="Filters" title="Filter by who has been in touch, source, or who added them" onClick={() => setShowFilters((v) => !v)} className={`relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${showFilters || activeFilters ? "bg-teal-50 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300" : "text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"}`}>
              <SlidersHorizontal className="h-4 w-4" aria-hidden />
              {activeFilters > 0 && <span className="absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-teal-600 px-1 text-[11px] font-semibold text-white">{activeFilters}</span>}
            </button>
            <Link href={`/mandates/${mandateContext.mandateId}/upload`} aria-label="Upload CVs" title="Upload many CVs at once. Everyone is added to this role" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800">
              <UploadCloud className="h-4 w-4" aria-hidden />
            </Link>
          </>
        }
        tools={
          newCount > 0 || showFilters ? (
            <div className="space-y-2">
              {newCount > 0 && (
                <Link href={`/mandates/${mandateContext.mandateId}/triage`} className="flex items-center gap-2 rounded-xl bg-teal-50 px-3 py-2 text-[14px] text-teal-900 transition-colors hover:bg-teal-100 dark:bg-teal-950/40 dark:text-teal-100 dark:hover:bg-teal-950/60" title="Go through the people nobody has opened yet, one at a time">
                  <Sparkles className="h-4 w-4 shrink-0 text-teal-600" aria-hidden />
                  <span className="min-w-0 flex-1"><b className="font-semibold">{newCount} new</b> to review</span>
                  <span className="shrink-0 font-semibold">Start →</span>
                </Link>
              )}
              {showFilters && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-50 px-2 py-1.5 dark:bg-slate-800/50">
                  {Object.keys(claimsByCandidate).length > 0 && (
                    <QuietSelect
                      label="Who has been in touch"
                      on={touchFilter !== "all"}
                      value={touchFilter}
                      onChange={setTouchFilter}
                      title="Nobody means no recruiter has messaged, emailed or logged a call with this person, and no one has said they will"
                      options={[
                        { value: "all", label: "Contact: anyone" },
                        { value: "nobody", label: `Nobody has contacted (${touchCounts.nobody})` },
                        { value: "byme", label: `Contacted by me (${touchCounts.byme})` },
                        { value: "byothers", label: `Contacted by someone else (${touchCounts.byothers})` },
                        { value: "claimed", label: `Being reached out to (${touchCounts.claimed})` },
                      ]}
                    />
                  )}
                  {sourceOptions.length > 0 && (
                    <QuietSelect
                      label="Source"
                      on={sourceFilter !== "all"}
                      value={sourceFilter}
                      onChange={(v) => {
                        setSourceFilter(v);
                        setRecruiterFilter("all");
                      }}
                      title="Filter by how these candidates entered the system"
                      options={[{ value: "all", label: "All sources" }, ...sourceOptions.map(([cb, label]) => ({ value: cb, label }))]}
                    />
                  )}
                  {recruiterOptions.length > 0 && (
                    <QuietSelect
                      label="Added by"
                      on={recruiterFilter !== "all"}
                      value={recruiterFilter}
                      onChange={setRecruiterFilter}
                      title="Drill down to which recruiter added these candidates"
                      options={[{ value: "all", label: "Added by: anyone" }, ...recruiterOptions.map((o) => ({ value: o.id, label: o.label }))]}
                    />
                  )}
                  {activeFilters > 0 && (
                    <button type="button" onClick={() => { setTouchFilter("all"); setSourceFilter("all"); setRecruiterFilter("all"); }} className="ml-auto h-8 rounded-lg px-2 text-[13px] font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-100">
                      Clear
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : null
        }
        mandateContext={mandateContext}
        applicationAnswersByCandidate={applicationAnswersByCandidate}
        resumeSignedUrlByCandidate={resumeSignedUrlByCandidate}
        voiceByCandidate={voiceByCandidate}
        waVoiceByCandidate={waVoiceByCandidate}
        aiCallByCandidate={aiCallByCandidate}
        savedCallByCandidate={savedCallByCandidate}
        claimsByCandidate={claimsByCandidate}
        paidByCandidate={paidByCandidate}
        callBackByCandidate={callBackByCandidate}
        isAdmin={isAdmin}
        initialPerson={initialPerson}
        needsOk={needsOk}
        reviewers={reviewers}
        roleReviewer={roleReviewer}
        viewerId={viewerId}
        recruiters={recruiters}
        staff={staff}
        byTurn={stageFilter === "shortlisted"}
        reviews={stageFilter === "reviews" || stageFilter === "assigned"}
      />
    </div>
  );

  return pipelineView;
}

// A filter shown as plain text, only as wide as what is picked. The real select sits invisibly on top, so it behaves as usual.
function QuietSelect({ label, value, onChange, options, title, className = "", on = false }: { on?: boolean; label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string; group?: string }[]; title?: string; className?: string }) {
  const groups = [...new Set(options.map((o) => o.group ?? ""))];
  const item = (o: { value: string; label: string }) => <option key={o.value} value={o.value}>{o.label}</option>;
  return (
    <span className={`relative inline-flex h-8 shrink-0 items-center gap-1 rounded-lg text-[13px] focus-within:ring-2 focus-within:ring-teal-500 ${on ? "bg-teal-600 px-2.5 font-semibold text-white hover:bg-teal-700" : "px-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"} ${className}`}>
      <span className="max-w-[11rem] truncate">{options.find((o) => o.value === value)?.label}</span>
      <ChevronDown className={`h-3.5 w-3.5 ${on ? "text-white" : "text-slate-400"}`} />
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} title={title} className="absolute inset-0 w-full cursor-pointer opacity-0">
        {groups.map((g) => (g ? <optgroup key={g} label={g}>{options.filter((o) => o.group === g).map(item)}</optgroup> : options.filter((o) => !o.group).map(item)))}
      </select>
    </span>
  );
}
