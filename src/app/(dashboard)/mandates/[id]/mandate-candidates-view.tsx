"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { MandateCandidateRow } from "./candidate-row";
import MandateCandidatesCards, { type PipelineSort } from "./mandate-candidates-cards";
import type { MandateScreeningContext } from "./mandate-screening-panel";
import type { ApplicationAnswer } from "./application-answers-quick-view";
import { STAGES } from "@/lib/mandate-stage";
import { isRecruiterDrivenSource, sourceChannelLabel } from "@/lib/candidate-source-label";

// Thin toggle wrapper -- Cards is the default (profile card per candidate); Board and Table are one click away (Board matches the reference
// ATS screenshot the user liked). Both views now share the same bulk
// selection + actions (shortlist, email JD, email to client, add-to-group,
// reject/remove) via MandateBulkActionsBar, so the full mandateContext
// (including clientContacts/clientResources) is passed to both.
export default function MandateCandidatesView({
  initialStage,
  rows,
  mandateContext,
  teamMembers = [],
  applicationAnswersByCandidate = {},
  resumeSignedUrlByCandidate = {},
  voiceByCandidate = {},
  waVoiceByCandidate = {},
}: {
  // Opened from Today with ?stage=shortlisted and similar, so the list lands
  // on the right pile instead of all 149 rows.
  initialStage?: string;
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
  // Per-candidate open "Flag for call" request (if any), so the flag button
  // can render a persistent "Flagged to X" state instead of always
  // reverting to the static "Flag for call" label.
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

  const stageFilteredRows = useMemo(
    () =>
      stageFilter === "all"
        ? rows
        : stageFilter === "active"
          ? rows.filter((r) => !["rejected", "pulled_back"].includes(r.stage))
          : rows.filter((r) => r.stage === stageFilter),
    [rows, stageFilter]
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

  const filteredRows = useMemo(
    () => (recruiterFilter === "all" ? sourceFilteredRows : sourceFilteredRows.filter((r) => r.candidate.created_by_user === recruiterFilter)),
    [sourceFilteredRows, recruiterFilter]
  );

  // The order of the list. Remembered in this browser, so someone who works newest first does not pick it every time.
  const [sort, setSort] = useState<PipelineSort>("fit");
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("pipeline-sort");
      // Read after mount: the server has no access to this browser's choice.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (saved === "new" || saved === "old") setSort(saved);
    } catch {}
  }, []);
  const pickSort = (next: PipelineSort) => {
    setSort(next);
    try {
      window.localStorage.setItem("pipeline-sort", next);
    } catch {}
  };

  const quiet = "h-8 max-w-[11rem] shrink-0 cursor-pointer rounded-lg border-0 bg-transparent px-1 text-[13px] text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800";
  const activeCount = rows.filter((r) => !["rejected", "pulled_back"].includes(r.stage)).length;

  const pipelineView = (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <select value={stageFilter} onChange={(e) => setStageFilter(e.target.value)} aria-label="Which people to show" className={`${quiet} font-medium capitalize`}>
            <option value="active">Active ({activeCount})</option>
            <option value="all">All ({rows.length})</option>
            {STAGES.filter((s) => stageCounts[s] || s === stageFilter).map((s) => (
              <option key={s} value={s}>
                {s.replace(/_/g, " ")} ({stageCounts[s] ?? 0})
              </option>
            ))}
          </select>
          <select value={sort} onChange={(e) => pickSort(e.target.value as PipelineSort)} aria-label="Sort the list" title="Newest and oldest go by the day the person applied or was added to this role" className={quiet}>
            <option value="fit">Best fit</option>
            <option value="new">Newest first</option>
            <option value="old">Oldest first</option>
          </select>
          {sourceOptions.length > 0 && (
            <select
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value);
                setRecruiterFilter("all");
              }}
              title="Filter by how these candidates entered the system"
              className={quiet}
            >
              <option value="all">All sources</option>
              {sourceOptions.map(([cb, label]) => (
                <option key={cb} value={cb}>
                  {label}
                </option>
              ))}
            </select>
          )}
          {recruiterOptions.length > 0 && (
            <select value={recruiterFilter} onChange={(e) => setRecruiterFilter(e.target.value)} title="Drill down to which recruiter added these candidates" className={quiet}>
              <option value="all">Added by: anyone</option>
              {recruiterOptions.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          )}
        </div>
        {newCount > 0 && (
          <Link href={`/mandates/${mandateContext.mandateId}/triage`} className="shrink-0 text-[13px] font-semibold text-teal-700 hover:underline dark:text-teal-300" title="Go through the people nobody has opened yet, one at a time">
            Review {newCount} new
          </Link>
        )}
      </div>

      <MandateCandidatesCards
        key={`${stageFilter}-${sourceFilter}-${recruiterFilter}`}
        rows={filteredRows}
        sort={sort}
        mandateContext={mandateContext}
        applicationAnswersByCandidate={applicationAnswersByCandidate}
        resumeSignedUrlByCandidate={resumeSignedUrlByCandidate}
        voiceByCandidate={voiceByCandidate}
        waVoiceByCandidate={waVoiceByCandidate}
      />
    </div>
  );

  return pipelineView;
}
