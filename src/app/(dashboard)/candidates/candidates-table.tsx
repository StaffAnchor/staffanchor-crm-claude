"use client";

import { POOL_TIER_LABEL, POOL_TIER_PILL } from "@/lib/talent-pool";
import { ProfileGroupBadge } from "./profile-group-badge";
import { MISSING_LABEL, TIER_PILL, type ReadinessTier } from "@/lib/readiness";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import WhatsAppShareModal from "@/components/whatsapp-share-modal";
import { ProfileRatingBadge, useProfileRatings } from "@/components/profile-rating";
import { formatExperience } from "@/lib/format-experience";
import {
  level1OptionsForProfileType,
  industryOptions,
  employmentStatusOptions,
  highestQualificationOptions,
  workModeOptions,
  fixedCtcOptions,
  ctcLabel,
  roleLevelOptions,
  noticePeriodOptions,
  relocationOptions,
} from "@/lib/candidate-options";
import ResumePreview from "./[id]/resume-preview";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import PaidCallBadge from "@/components/paid-call-badge";
import CandidateList, { type LastCall } from "./candidate-list";
import ClaimChips, { type RowClaims } from "@/components/claims/claim-chips";
import type { PaidCall } from "@/lib/paid-calls";
import { isRecruiterDrivenSource, sourceChannelLabel } from "@/lib/candidate-source-label";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  ArrowUpRight,
  Settings2,
  GripVertical,
  ChevronUp,
  ChevronDown,
  RotateCcw,
  X,
  Trash2,
  Link2,
  Send as SendIcon,
  Loader2,
  Sparkles,
  FolderPlus,
  Download,
  MessageCircle,
  Star,
  Mic,
} from "lucide-react";

export type OpenMandate = {
  id: string;
  role_title: string;
  client_name: string;
};

// A recruiter/admin who can own a candidate record -- fetched once
// server-side (candidates/page.tsx) and passed down so the Owner column's
// dropdown and the "My Candidates" filter don't each need their own fetch.
export type TeamMember = {
  id: string;
  full_name: string | null;
  email: string;
};

export type CandidateRow = {
  id: string;
  candidate_number: number | null;
  full_name: string;
  email: string;
  phone: string | null;
  current_location: string | null;
  current_employer: string | null;
  current_job_title: string | null;
  category: string | null;
  profile_group?: string | null;
  profile_subgroup?: string | null;
  profile_group_also?: string | null;
  profile_group_needs_review?: boolean | null;
  profile_group_reason?: string | null;
  city_canonical?: string | null;
  employer_canonical?: string | null;
  readiness_score?: number | null;
  readiness_tier?: string | null;
  role_fit?: { suggested_count: number; strong_count: number; top_roles: { mandate_id: string; title: string; fit: string; score: number }[] | null } | null;
  readiness_missing?: string[] | null;
  sub_domain: string | null;
  secondary_sub_domains: string[] | null;
  total_experience_years: number | null;
  current_fixed_ctc: number | null;
  expected_fixed_ctc: number | null;
  notice_period: string | null;
  current_employment_status: string | null;
  highest_qualification: string | null;
  work_mode: string | null;
  open_to_relocation: string | null;
  status: string;
  current_industry: string | null;
  industries: string[] | null;
  created_by: string | null;
  // Who actually created this record -- set once at insert, never
  // touched by owner reassignment (admin_reassign_candidate_owner only
  // updates owner_id) -- so this is the true "who uploaded this CV" for
  // recruiter-driven created_by values. See candidate-source-label.ts.
  created_by_user: string | null;
  recruiter_assessment: Record<string, unknown> | null;
  segment_data: Record<string, unknown> | null;
  owner_id: string | null;
  verification_level: number | null;
  resume_file_url: string | null;
  // Pre-computed server-side (candidates/page.tsx batches every visible
  // row's resume into one createSignedUrls call) so this row never needs
  // its own client-side Storage round trip -- see ResumeCell below.
  resume_signed_url: string | null;
  ai_summary: string | null;
  // AI-derived, tenure-weighted 0-100 score computed from the candidate's
  // merged resume + profile career timeline (src/lib/career-timeline.ts,
  // computeStabilityScore) -- distinct from recruiter_assessment.job_stability
  // above, which is the recruiter's own subjective judgment call. This is the
  // automated one, populated as soon as a resume is on file (see
  // generateCareerTimelineForCandidate, now fired on every new candidate).
  stability_score: number | null;
  created_at: string;
  updated_at?: string | null;
  // Practice + seniority tags (see candidate_practices / practices tables) --
  // pre-joined server-side (candidates/page.tsx) rather than fetched per-row,
  // same batching approach as resume_signed_url above.
  practices?: { name: string; seniority_band: string; is_primary: boolean }[];
  // Funding stage of the current or last company, when we know it.
  funding?: { stages: string[]; companies: string[] } | null;
};

// Mirrors the score thresholds inside computeStabilityScore (avgMonths >= 30
// -> "Stable", >= 15 -> "Some Movement", else "Frequent Job-Hopper"), just
// re-expressed against the already-computed 0-100 score stored on the row
// (score = avgMonths / 42 * 100) so this table doesn't need the full merged
// timeline just to render a label.
function stabilityLabelForScore(score: number): "Stable" | "Some Movement" | "Frequent Job-Hopper" {
  if (score >= 71) return "Stable";
  if (score >= 36) return "Some Movement";
  return "Frequent Job-Hopper";
}

const STATUS_LABEL: Record<string, string> = {
  awaiting_input: "Awaiting Input",
  lead: "Lead",
  registered: "Registered",
  under_review: "Under Review",
  // This is candidates.status (profile lifecycle), a different field from
  // candidate_mandate_links.stage -- which also has its own "shortlisted"
  // value plus a separate "client_shortlisted". Suffixed to stop the three
  // from reading as the same thing (gap #7, July 2026 audit).
  shortlisted: "Shortlisted (profile)",
  submitted: "Submitted",
  client_interview: "Client Interview",
  offer: "Offer",
  placed: "Placed",
  alumni: "Alumni",
  inactive: "Inactive",
};

// ROS Phase 3: statuses now map onto the shared 6-tone Badge system
// instead of 11 bespoke one-off colors -- consolidates the palette per
// the brief's "avoid too many colors" guidance while keeping open vs.
// closed vs. at-risk states visually distinct.
const STATUS_TONE: Record<string, BadgeTone> = {
  awaiting_input: "warning",
  lead: "neutral",
  registered: "info",
  under_review: "accent",
  shortlisted: "success",
  submitted: "accent",
  client_interview: "info",
  offer: "success",
  placed: "success",
  alumni: "neutral",
  inactive: "danger",
};

// Profile-lifecycle-only values a candidate's Status can actually be set to
// from this quick-edit (mirrors status-control.tsx, Phase 1's split of
// profile lifecycle from per-mandate pipeline stage). Legacy pipeline
// values (shortlisted/submitted/etc.) some older rows still carry are left
// out of the option list -- editing those belongs on the per-mandate panel,
// not this field -- but still render correctly via STATUS_LABEL above.
const LIFECYCLE_STATUSES = ["awaiting_input", "lead", "registered", "under_review", "alumni", "inactive"];

const CREATED_BY_TONE: Record<string, BadgeTone> = {
  quick_apply: "accent",
  self_registration: "info",
  candidate_self_signup: "info",
  recruiter_created: "neutral",
  bulk_resume_upload: "warning",
  bulk_import: "neutral",
  browser_extension: "warning",
  linkedin_sourced: "warning",
};

const CATEGORY_LABEL: Record<string, string> = {
  b2b_sales: "B2B Sales",
  b2c_sales: "B2C Sales",
  non_sales: "Non-Sales",
};

const RECOMMENDATION_TONE: Record<string, BadgeTone> = {
  "Strong Fit": "success",
  "Fit with Reservations": "warning",
  "Not a Fit": "danger",
};

function initialsFor(name: string | null | undefined) {
  if (!name) return "?";
  return name
    .split(" ")
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" });
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true });
}

function ScoreCell({ value }: { value: number | undefined }) {
  if (!value) return <span className="text-xs text-slate-300">—</span>;
  return (
    <span className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <span
          key={n}
          className={`h-1.5 w-1.5 rounded-full ${n <= value ? "bg-teal-500" : "bg-slate-200 dark:bg-slate-700"}`}
        />
      ))}
      <span className="ml-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">{value}/5</span>
    </span>
  );
}

// Dropdown labels for a CTC cell: the whole-number options, plus the stored value itself when it is not one of them
// (11.5, 4.75), so it reads "₹11.5 LPA" and not a bare number.
function ctcLabels(current: number | null): Record<string, string> {
  const labels = Object.fromEntries(fixedCtcOptions.map((o) => [String(o.value), `₹${o.label}`]));
  if (current != null) labels[String(current)] = `₹${ctcLabel(current)}`;
  return labels;
}

// One-click quick-edit for the 8 fields simple/safe enough for a single
// flat dropdown (Primary Specialization, Current Industry, Employment
// Status, Highest Qualification, Work Mode, Current/Expected Fixed CTC,
// profile Status) -- click the current value, pick a new one, saves
// immediately via the same direct supabase.from("candidates").update()
// pattern already used elsewhere on this table (bulk delete/map) and on
// the mandate-stage quick-edit (mandate-candidates-table.tsx). Deliberately
// NOT used for fields needing multi-select, numeric-with-dependent-logic,
// or "Other, specify" branching (Secondary Specialization, CTC bands tied
// to role type, etc.) -- those still require the full Edit Profile modal.
function InlineSelectCell({
  value,
  options,
  labels,
  disabledOption,
  placeholder = "—",
  renderClosed,
  onSave,
}: {
  value: string | null;
  options: string[];
  labels?: Record<string, string>;
  // A currently-stored value that isn't in `options` (e.g. a legacy status)
  // -- shown as a disabled, labeled option so it doesn't silently vanish
  // from the select the moment this cell renders.
  disabledOption?: { value: string; label: string } | null;
  placeholder?: string;
  // Optional custom display for the closed (non-editing) state -- e.g. the
  // colored Badge status/industry used elsewhere, instead of plain text.
  renderClosed?: (value: string) => React.ReactNode;
  onSave: (next: string) => Promise<void> | void;
}) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  if (editing) {
    return (
      <select
        autoFocus
        defaultValue={value ?? ""}
        disabled={saving}
        onClick={(e) => e.stopPropagation()}
        onBlur={() => setEditing(false)}
        onChange={async (e) => {
          const next = e.target.value;
          if (!next) {
            setEditing(false);
            return;
          }
          setSaving(true);
          await onSave(next);
          setSaving(false);
          setEditing(false);
        }}
        className="text-[13px] rounded-md border border-teal-300 dark:border-teal-700 px-1.5 py-1 bg-white dark:bg-slate-800 max-w-[170px] focus:outline-none focus:ring-2 focus:ring-teal-500/30"
      >
        <option value="">{placeholder}</option>
        {disabledOption && !options.includes(disabledOption.value) && (
          <option value={disabledOption.value} disabled>
            {disabledOption.label} (legacy)
          </option>
        )}
        {options.map((o) => (
          <option key={o} value={o}>
            {labels?.[o] ?? o}
          </option>
        ))}
      </select>
    );
  }

  // Editable cells need to read as editable at a glance, not just on hover
  // -- a recruiter scanning the table has no reason to hover over a cell
  // that looks like plain text. A small always-visible chevron plus a
  // faint dashed underline gives the "this is a dropdown" cue up front;
  // hover just deepens it (color shift) to confirm on approach.
  // The look is written once in globals.css (ros-cell-*), and the chevron is a CSS shape, instead of repeating long class lists and an
  // inline icon on every one of the table's ~1,500 editable cells.
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        setEditing(true);
      }}
      title="Click to edit"
      className="ros-cell-btn"
    >
      {value ? (
        renderClosed ? (
          <span className="ros-cell-closed">
            {renderClosed(value)}
            <i className="ros-chev" aria-hidden />
          </span>
        ) : (
          <span className="ros-cell-val">
            <span className="truncate">{labels?.[value] ?? value}</span>
            <i className="ros-chev" aria-hidden />
          </span>
        )
      ) : (
        <span className="ros-cell-val ros-cell-empty">
          {placeholder}
          <i className="ros-chev" aria-hidden />
        </span>
      )}
    </button>
  );
}

// The CV link is asked for when Preview is pressed, not prepared for every row on every visit (that made the whole list wait
// for up to 100 links before it could appear).
function ResumeCell({ candidateId, resumeFileUrl }: { candidateId: string; resumeFileUrl: string | null }) {
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "missing">("idle");
  if (!resumeFileUrl) return <span className="text-xs text-slate-300">—</span>;
  if (url) return <ResumePreview signedUrl={url} fileName={resumeFileUrl.replace(/^resumes\//, "")} label="Preview" candidateId={candidateId} defaultOpen />;
  if (state === "missing") return <span className="text-xs text-red-500">Not found</span>;
  return (
    <button
      type="button"
      disabled={state === "loading"}
      onClick={async () => {
        setState("loading");
        try {
          const r = await fetch(`/api/calls/cv-url?id=${candidateId}`);
          const d = r.ok ? ((await r.json()) as { url: string | null }) : { url: null };
          if (d.url) setUrl(d.url);
          else setState("missing");
        } catch {
          setState("missing");
        }
      }}
      className="flex items-center gap-1.5 rounded-ros-md bg-teal-50 px-3 py-1.5 text-[13px] font-medium text-teal-700 transition-all duration-200 ease-ros hover:bg-teal-100 disabled:opacity-60"
    >
      {state === "loading" ? "Opening…" : "Preview"}
    </button>
  );
}

function PreviousIndustriesCell({
  current,
  industries,
}: {
  current: string | null;
  industries: string[] | null;
}) {
  const [hover, setHover] = useState(false);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const former = (industries ?? []).filter((i) => i !== current);

  if (former.length === 0) return <span className="text-xs text-slate-300">—</span>;

  const MAX_SHOWN = 2;
  const shown = former.slice(0, MAX_SHOWN);
  const overflow = former.length - shown.length;

  function handleEnter() {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    const estHeight = 44 + former.length * 22;
    const spaceAbove = rect.top;
    const spaceBelow = window.innerHeight - rect.bottom;
    const showAbove = spaceAbove >= estHeight || spaceAbove > spaceBelow;
    let left = rect.left;
    const maxLeft = window.innerWidth - 272;
    if (left > maxLeft) left = Math.max(12, maxLeft);
    setPos({
      left,
      top: showAbove ? undefined : rect.bottom + 6,
      bottom: showAbove ? window.innerHeight - rect.top + 6 : undefined,
    });
    setHover(true);
  }

  return (
    <div
      ref={wrapRef}
      className="flex flex-wrap items-center gap-1 max-w-[180px] cursor-default"
      onMouseEnter={handleEnter}
      onMouseLeave={() => setHover(false)}
    >
      {shown.map((i) => (
        <span key={i} className="text-xs bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 px-1.5 py-0.5 rounded-full whitespace-nowrap">
          {i}
        </span>
      ))}
      {overflow > 0 && <span className="text-xs text-slate-400">+{overflow}</span>}
      {hover && pos && (
        <div
          className="fixed z-[60] w-64 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg p-2.5"
          style={{ left: pos.left, top: pos.top, bottom: pos.bottom }}
        >
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide mb-1.5">
            All previous industries ({former.length})
          </p>
          <div className="flex flex-wrap gap-1">
            {former.map((i) => (
              <span key={i} className="text-xs bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 px-1.5 py-0.5 rounded-full whitespace-nowrap">
                {i}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// Role Level = the seniority band (IC / Team Lead / Manager / .../ VP-Head).
// Role Type = the separate IC-vs-people-manager flag. These were previously
// collapsed into one column mislabeled "IC / Team Lead" that actually only
// showed Role Level -- split into two honestly-labeled columns below.
function roleLevelFor(c: CandidateRow): string {
  const seg = c.segment_data ?? {};
  const level = seg["role_level"];
  if (!level) return "—";
  return String(level);
}

function roleTypeFor(c: CandidateRow): string {
  const seg = c.segment_data ?? {};
  const rawType = seg["role_type"];
  const team = seg["team_size"] ?? seg["team"];
  if (!rawType) return "—";
  const typeStr = String(rawType);
  const label = typeStr === "Team Lead" ? "Leading a Team" : typeStr === "IC" ? "Individual Contributor" : typeStr;
  if (typeStr === "Team Lead" && team) return `${label} · Team of ${team}`;
  return label;
}

// role_type is stored as the short "IC" / "Team Lead" strings inside
// segment_data (see roleTypeFor above) -- distinct from the longer display
// labels used on the intake form, so the inline quick-edit needs its own
// stored-value <-> label map rather than reusing candidate-options' display
// list directly.
const ROLE_TYPE_STORED = ["IC", "Team Lead"];
const ROLE_TYPE_LABEL: Record<string, string> = {
  IC: "Individual Contributor (IC)",
  "Team Lead": "Leading a Team",
};

// updateField is threaded into every column's render so the handful of
// quick-editable columns (InlineSelectCell) can write straight back to
// Supabase without each needing its own copy of the update/refresh logic --
// most columns simply ignore the second argument. Role Level/Role Type live
// inside the segment_data jsonb column rather than as their own columns, so
// they need updateSegmentField instead, which merges the one key into the
// existing object rather than overwriting the whole thing.
type RenderHelpers = {
  sourceJobByCandidate: Record<string, SourceJob>;
  updateField: (id: string, field: string, value: unknown) => Promise<void>;
  reassignOwner: (id: string, newOwnerId: string | null) => Promise<void>;
  isAdmin: boolean;
  updateSegmentField: (id: string, current: Record<string, unknown> | null, key: string, value: unknown) => Promise<void>;
  updateVerification: (id: string, level: number) => Promise<void>;
  teamMembers: TeamMember[];
  // Lets the Stability Score column offer a one-click "Generate" action
  // right where the gap is visible, instead of a dead-end "Not yet
  // generated" label that sends a recruiter hunting for the button on the
  // candidate's own profile page. generatingStability tracks in-flight
  // candidate IDs so the button can show a spinner and disable itself
  // rather than let a recruiter fire the same generation twice.
  generateStabilityScore: (id: string) => Promise<void>;
  generatingStability: Set<string>;
};

// Recruiter/admin display name, first-name-first, falling back to email --
// same convention as elsewhere (employer-inquiries owner dropdown).
function teamMemberLabel(m: TeamMember) {
  return m.full_name?.trim() || m.email;
}

type ColumnDef = {
  key: string;
  label: string;
  render: (c: CandidateRow, helpers: RenderHelpers) => React.ReactNode;
  headerClassName?: string;
};

const PRACTICE_SENIORITY_LABEL: Record<string, string> = {
  ic: "IC",
  team_lead: "Team Lead",
  manager: "Manager",
  director: "Director",
  vp_plus: "VP+",
};

const COLUMN_DEFS: ColumnDef[] = [
  {
    key: "created_at",
    label: "Profile Created",
    render: (c) => (
      <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
        {formatDate(c.created_at)}
        <span className="block text-[12px] text-slate-400 dark:text-slate-500">{formatTime(c.created_at)}</span>
        {c.updated_at && formatDate(c.updated_at) !== formatDate(c.created_at) ? <span className="block text-[12px] text-slate-400 dark:text-slate-500">Updated {formatDate(c.updated_at)}, {formatTime(c.updated_at)}</span> : null}
      </span>
    ),
  },
  {
    key: "owner",
    label: "Owner",
    // Every candidate is auto-assigned an owner on creation (recruiter-created
    // -> the creating recruiter; self-registered -> round robin across
    // recruiters; job-application -> round robin among recruiters staffed on
    // that mandate) -- see admin_reassign_candidate_owner / the DB trigger
    // guard. Reassignment is admin-only now (previously any staff role could
    // silently move a candidate off a recruiter's plate) so it goes through
    // that RPC instead of a raw column update; non-admins get a read-only chip.
    render: (c, { reassignOwner, teamMembers, isAdmin }) => {
      const renderChip = (v: string | null | undefined) => {
        const m = teamMembers.find((tm) => tm.id === v);
        return (
          <span className="inline-flex items-center gap-1.5">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-teal-50 dark:bg-teal-950/50 text-xs font-semibold text-teal-700 dark:text-teal-300">
              {initialsFor(m ? teamMemberLabel(m) : "?")}
            </span>
            <span className="text-slate-600 dark:text-slate-300 truncate max-w-[100px]">{m ? teamMemberLabel(m) : v ?? "Unassigned"}</span>
          </span>
        );
      };
      if (!isAdmin) {
        return renderChip(c.owner_id);
      }
      return (
        <InlineSelectCell
          value={c.owner_id}
          options={teamMembers.map((m) => m.id)}
          labels={Object.fromEntries(teamMembers.map((m) => [m.id, teamMemberLabel(m)]))}
          placeholder="Unassigned"
          renderClosed={renderChip}
          onSave={(v) => reassignOwner(c.id, v)}
        />
      );
    },
  },
  {
    key: "verification_level",
    label: "Verified",
    // 0=self-reported / 1=recruiter call / 2=reference triangulated /
    // 3=outcome confirmed -- a dated, tiered status instead of a binary
    // badge that silently goes stale. Bumping it here also stamps
    // verified_at/verified_by so the date shown elsewhere (passport,
    // client shortlist) stays honest.
    render: (c, { updateVerification }) => {
      const level = c.verification_level ?? 0;
      const TONE: Record<number, BadgeTone> = { 0: "neutral", 1: "info", 2: "accent", 3: "success" };
      const LABEL: Record<number, string> = {
        0: "Self-reported",
        1: "Call-verified",
        2: "Reference-checked",
        3: "Outcome-confirmed",
      };
      return (
        <InlineSelectCell
          value={String(level)}
          options={["0", "1", "2", "3"]}
          labels={{ "0": LABEL[0], "1": LABEL[1], "2": LABEL[2], "3": LABEL[3] }}
          renderClosed={(v) => (
            <Badge tone={TONE[Number(v)] ?? "neutral"} size="sm" className="normal-case tracking-normal">
              {LABEL[Number(v)] ?? v}
            </Badge>
          )}
          onSave={(v) => updateVerification(c.id, Number(v))}
        />
      );
    },
  },
  {
    key: "email",
    label: "Email",
    render: (c) =>
      /\.invalid$/i.test(c.email ?? "") ? (
        <span className="text-amber-600 dark:text-amber-400 block text-[13px]">No email yet</span>
      ) : (
        <span className="text-slate-500 dark:text-slate-400 truncate block max-w-[180px]">{c.email}</span>
      ),
  },
  {
    key: "phone",
    label: "Number",
    render: (c) => <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">{c.phone ?? "—"}</span>,
  },
  {
    key: "current_fixed_ctc",
    label: "Current Fixed CTC",
    render: (c, { updateField }) => {
      // Pay-to-experience ratio (CTC in lakhs / years). 1.5 or more is the bar for the top tier.
      const ratio = c.current_fixed_ctc && c.current_fixed_ctc > 0 && Number(c.total_experience_years) >= 1 ? Number(c.current_fixed_ctc) / Number(c.total_experience_years) : null;
      return (
      <div>
      <InlineSelectCell
        value={c.current_fixed_ctc != null ? String(c.current_fixed_ctc) : null}
        options={fixedCtcOptions.map((o) => String(o.value))}
        labels={ctcLabels(c.current_fixed_ctc)}
        disabledOption={c.current_fixed_ctc != null && !fixedCtcOptions.some((o) => o.value === c.current_fixed_ctc) ? { value: String(c.current_fixed_ctc), label: `₹${ctcLabel(c.current_fixed_ctc!)}` } : null}
        onSave={(v) => updateField(c.id, "current_fixed_ctc", Number(v))}
      />
      {ratio !== null && (
        <span className={`mt-0.5 block text-[12px] tabular-nums ${ratio >= 1.5 ? "font-medium text-emerald-700 dark:text-emerald-400" : "text-slate-400"}`} title="Current pay in lakhs divided by years of experience. 1.5 or more is the bar for the top tier.">
          ratio {ratio.toFixed(1)}
        </span>
      )}
      </div>
      );
    },
  },
  {
    key: "total_experience_years",
    label: "Total Experience",
    render: (c) => (
      <span className="text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
        {formatExperience(c.total_experience_years)}
      </span>
    ),
  },
  {
    key: "current_job_title",
    label: "Current Title",
    render: (c) => <span className="text-slate-500 dark:text-slate-400 truncate block max-w-[160px]">{c.current_job_title ?? "—"}</span>,
  },
  {
    key: "current_employer",
    label: "Current Company",
    render: (c) => (
      <span className="block max-w-[160px]">
        <span className="text-slate-500 dark:text-slate-400 truncate block" title={c.current_employer ?? undefined}>{c.employer_canonical ?? c.current_employer ?? "—"}</span>
        {c.funding && c.funding.stages.length > 0 && (
          <span className="mt-0.5 inline-block rounded-full bg-teal-50 px-1.5 text-[11px] font-medium text-teal-800 dark:bg-teal-950/40 dark:text-teal-200" title={`Current or last company: ${c.funding.companies.join(", ")}`}>
            {c.funding.stages.map((s) => (s === "seed" ? "Seed" : s === "series_a" ? "Series A" : s === "series_b_plus" ? "Series B+" : s === "bootstrapped" ? "Bootstrapped" : "Established")).join(" · ")}
          </span>
        )}
      </span>
    ),
  },
  {
    key: "readiness",
    label: "Readiness",
    render: (c) => {
      const tier = (c.readiness_tier ?? "needs_work") as ReadinessTier;
      const missing = (c.readiness_missing ?? []).map((k) => MISSING_LABEL[k] ?? k);
      return (
        <span
          className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ring-1 ${TIER_PILL[tier]}`}
          title={missing.length ? `Missing: ${missing.join(", ")}` : "Nothing missing"}
        >
          {c.readiness_score ?? "—"}
        </span>
      );
    },
  },
  {
    key: "role_fit",
    label: "Suggested roles",
    render: (c) => {
      const rf = c.role_fit;
      const roles = rf?.top_roles ?? [];
      if (!rf || roles.length === 0) return <span className="text-slate-300 dark:text-slate-600">—</span>;
      const first = roles[0];
      const strong = first.fit === "strong";
      return (
        <div className="flex max-w-[210px] flex-col items-start gap-0.5" title={roles.map((r) => `${r.title} (${r.fit}, ${r.score})`).join("\n")}>
          <Link
            href={`/mandates/${first.mandate_id}`}
            className={`inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${
              strong ? "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-800" : "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-800"
            }`}
          >
            <span className="truncate">{first.title.trim()}</span>
            <span className="shrink-0 tabular-nums opacity-80">{first.score}</span>
          </Link>
          {rf.suggested_count > 1 && <span className="text-xs text-slate-400">+{rf.suggested_count - 1} more{rf.strong_count > 1 ? `, ${rf.strong_count} strong` : ""}</span>}
        </div>
      );
    },
  },
  {
    key: "profile_group",
    label: "Profile group",
    render: (c) => (
      <ProfileGroupBadge group={c.profile_group} subgroup={c.profile_subgroup} also={c.profile_group_also} needsReview={!!c.profile_group_needs_review} reason={c.profile_group_reason} />
    ),
  },
  {
    key: "category",
    label: "Current Profile Type",
    render: (c) => (
      <div>
        <span className="text-slate-700 dark:text-slate-300">{CATEGORY_LABEL[c.category ?? ""] ?? "—"}</span>
        {c.sub_domain && <div className="text-xs text-slate-400 truncate max-w-[140px]">{c.sub_domain}</div>}
      </div>
    ),
  },
  {
    key: "practices",
    label: "Practice",
    render: (c) => {
      if (!c.practices || c.practices.length === 0) {
        return <span className="text-xs text-slate-300">Not tagged</span>;
      }
      return (
        <div className="flex max-w-[190px] flex-col items-start gap-1">
          {c.practices.map((p) => {
            const text = `${p.name} · ${PRACTICE_SENIORITY_LABEL[p.seniority_band] ?? p.seniority_band}`;
            return (
              <span
                key={p.name}
                title={text}
                className={`block max-w-full truncate rounded-full px-2 py-0.5 text-xs font-medium ${p.is_primary ? "bg-teal-50 text-teal-800 ring-1 ring-teal-200 dark:bg-teal-950/40 dark:text-teal-200 dark:ring-teal-800" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"}`}
              >
                {text}
              </span>
            );
          })}
        </div>
      );
    },
  },
  {
    key: "current_location",
    label: "Location",
    render: (c) => <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap" title={c.current_location ?? undefined}>{c.city_canonical ?? c.current_location ?? "—"}</span>,
  },
  {
    key: "role_level",
    label: "Role Level",
    render: (c, { updateSegmentField }) => (
      <InlineSelectCell
        value={(c.segment_data?.["role_level"] as string | undefined) ?? null}
        options={[...roleLevelOptions]}
        onSave={(v) => updateSegmentField(c.id, c.segment_data, "role_level", v)}
      />
    ),
  },
  {
    key: "role_type",
    label: "Role Type",
    render: (c, { updateSegmentField }) => (
      <InlineSelectCell
        value={(c.segment_data?.["role_type"] as string | undefined) ?? null}
        options={ROLE_TYPE_STORED}
        labels={ROLE_TYPE_LABEL}
        renderClosed={() => <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">{roleTypeFor(c)}</span>}
        onSave={(v) => updateSegmentField(c.id, c.segment_data, "role_type", v)}
      />
    ),
  },
  {
    key: "recommendation",
    label: "Recruiter's Assessment",
    render: (c) => {
      const rec = (c.recruiter_assessment?.["overall_recommendation"] as string | undefined) ?? undefined;
      if (!rec) return <span className="text-xs text-slate-400">Not assessed</span>;
      return (
        <Badge tone={RECOMMENDATION_TONE[rec] ?? "neutral"} size="sm" className="normal-case tracking-normal">
          {rec}
        </Badge>
      );
    },
  },
  {
    key: "status",
    label: "Status",
    render: (c, { updateField }) => {
      const isLegacy = !LIFECYCLE_STATUSES.includes(c.status);
      return (
        <InlineSelectCell
          value={c.status}
          options={LIFECYCLE_STATUSES}
          labels={STATUS_LABEL}
          disabledOption={isLegacy ? { value: c.status, label: STATUS_LABEL[c.status] ?? c.status } : null}
          renderClosed={(v) => (
            <Badge tone={STATUS_TONE[v] ?? "neutral"} size="sm" className="normal-case tracking-normal">
              {STATUS_LABEL[v] ?? v}
            </Badge>
          )}
          onSave={(v) => updateField(c.id, "status", v)}
        />
      );
    },
  },
  {
    key: "origin",
    label: "Source",
    render: (c, { teamMembers, sourceJobByCandidate }) => {
      if (!c.created_by) return <span className="text-xs text-slate-300">—</span>;
      const channel = sourceChannelLabel(c.created_by, null);
      if (isRecruiterDrivenSource(c.created_by)) {
        const m = teamMembers.find((tm) => tm.id === c.created_by_user);
        const recruiterName = m ? teamMemberLabel(m) : c.created_by_user ? "Unknown" : "Unassigned";
        return (
          <span className="inline-flex flex-col gap-0.5">
            <Badge tone={CREATED_BY_TONE[c.created_by] ?? "neutral"} size="sm" className="normal-case tracking-normal w-fit">
              {channel}
            </Badge>
            <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[130px]" title={recruiterName}>
              {recruiterName}
            </span>
          </span>
        );
      }
      const job = c.created_by === "quick_apply" ? sourceJobByCandidate[c.id] : undefined;
      const badge = (
        <Badge tone={CREATED_BY_TONE[c.created_by] ?? "neutral"} size="sm" className="normal-case tracking-normal w-fit">
          {channel}
        </Badge>
      );
      if (!job) return badge;
      return (
        <span className="inline-flex flex-col gap-0.5">
          {badge}
          <Link
            href={`/mandates/${job.mandate_id}`}
            onClick={(e) => e.stopPropagation()}
            className="max-w-[190px] hover:underline"
            title={`${job.role_title} at ${job.client_name}${job.more > 0 ? `, and ${job.more} more applied to since` : ""}`}
          >
            <span className="block truncate text-xs font-medium text-slate-700 dark:text-slate-300">{job.role_title}</span>
            <span className="block truncate text-xs text-slate-400">
              {job.client_name}
              {job.more > 0 ? ` · +${job.more} more` : ""}
            </span>
          </Link>
        </span>
      );
    },
  },
  {
    key: "current_industry",
    label: "Current Industry",
    render: (c, { updateField }) => (
      <InlineSelectCell
        value={c.current_industry}
        options={[...industryOptions]}
        renderClosed={(v) => (
          <Badge tone="success" size="sm" className="normal-case tracking-normal">
            {v}
          </Badge>
        )}
        onSave={(v) => updateField(c.id, "current_industry", v)}
      />
    ),
  },
  {
    key: "previous_industries",
    label: "Previous Industries",
    render: (c) => <PreviousIndustriesCell current={c.current_industry} industries={c.industries} />,
  },
  {
    key: "sub_domain",
    label: "Primary Specialization",
    render: (c, { updateField }) => {
      // Options depend on the candidate's own Current Profile Type (category)
      // -- same as the full Edit Profile modal's level1OptionsForProfileType
      // call. Without a category set there's no meaningful option list, so
      // the cell stays plain (unclickable) text, same as before.
      const options = level1OptionsForProfileType(c.category ?? null);
      if (options.length === 0) {
        return <span className="text-slate-500 dark:text-slate-400 truncate block max-w-[160px]">{c.sub_domain ?? "—"}</span>;
      }
      return (
        <InlineSelectCell
          value={c.sub_domain}
          options={options}
          onSave={(v) => updateField(c.id, "sub_domain", v)}
        />
      );
    },
  },
  {
    key: "current_employment_status",
    label: "Employment Status",
    render: (c, { updateField }) => (
      <InlineSelectCell
        value={c.current_employment_status}
        options={[...employmentStatusOptions]}
        onSave={(v) => updateField(c.id, "current_employment_status", v)}
      />
    ),
  },
  {
    key: "notice_period",
    label: "Days to Join",
    render: (c, { updateField }) => (
      <InlineSelectCell
        value={c.notice_period}
        options={[...noticePeriodOptions]}
        onSave={(v) => updateField(c.id, "notice_period", v)}
      />
    ),
  },
  {
    key: "expected_fixed_ctc",
    label: "Expected Fixed CTC",
    render: (c, { updateField }) => (
      <InlineSelectCell
        value={c.expected_fixed_ctc != null ? String(c.expected_fixed_ctc) : null}
        options={fixedCtcOptions.map((o) => String(o.value))}
        labels={ctcLabels(c.expected_fixed_ctc)}
        disabledOption={c.expected_fixed_ctc != null && !fixedCtcOptions.some((o) => o.value === c.expected_fixed_ctc) ? { value: String(c.expected_fixed_ctc), label: `₹${ctcLabel(c.expected_fixed_ctc!)}` } : null}
        onSave={(v) => updateField(c.id, "expected_fixed_ctc", Number(v))}
      />
    ),
  },
  {
    key: "highest_qualification",
    label: "Highest Qualification",
    render: (c, { updateField }) => (
      <InlineSelectCell
        value={c.highest_qualification}
        options={[...highestQualificationOptions]}
        onSave={(v) => updateField(c.id, "highest_qualification", v)}
      />
    ),
  },
  {
    key: "work_mode",
    label: "Work Mode",
    render: (c, { updateField }) => (
      <InlineSelectCell
        value={c.work_mode}
        options={[...workModeOptions]}
        onSave={(v) => updateField(c.id, "work_mode", v)}
      />
    ),
  },
  {
    key: "open_to_relocation",
    label: "Open to Relocation",
    render: (c, { updateField }) => (
      <InlineSelectCell
        value={c.open_to_relocation}
        options={[...relocationOptions]}
        onSave={(v) => updateField(c.id, "open_to_relocation", v)}
      />
    ),
  },
  {
    key: "languages_known",
    label: "Languages Known",
    render: (c) => {
      const langs = (c.segment_data?.["languages_known"] as string[] | undefined) ?? [];
      return langs.length ? (
        <span className="text-slate-500 dark:text-slate-400 truncate block max-w-[160px]">{langs.join(", ")}</span>
      ) : (
        <span className="text-xs text-slate-300">—</span>
      );
    },
  },
  {
    key: "secondary_sub_domains",
    label: "Secondary Specializations",
    render: (c) =>
      c.secondary_sub_domains && c.secondary_sub_domains.length ? (
        <span className="text-slate-500 dark:text-slate-400 truncate block max-w-[180px]">
          {c.secondary_sub_domains.join(", ")}
        </span>
      ) : (
        <span className="text-xs text-slate-300">—</span>
      ),
  },
  {
    key: "resume",
    label: "Resume",
    render: (c) => <ResumeCell candidateId={c.id} resumeFileUrl={c.resume_file_url} />,
  },
  {
    key: "communication_score",
    label: "Communication",
    render: (c) => <ScoreCell value={c.recruiter_assessment?.["communication_score"] as number | undefined} />,
  },
  {
    key: "confidence_score",
    label: "Confidence",
    render: (c) => <ScoreCell value={c.recruiter_assessment?.["confidence_score"] as number | undefined} />,
  },
  {
    key: "coachability_score",
    label: "Attitude / Coachability",
    render: (c) => <ScoreCell value={c.recruiter_assessment?.["coachability_score"] as number | undefined} />,
  },
  {
    key: "job_stability",
    label: "Job Stability",
    render: (c) => (
      <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
        {(c.recruiter_assessment?.["job_stability"] as string | undefined) ?? "—"}
      </span>
    ),
  },
  {
    key: "stability_score",
    label: "Stability Score (AI)",
    render: (c, { generateStabilityScore, generatingStability }) => {
      const score = c.stability_score;
      if (score === null || score === undefined) {
        const generating = generatingStability.has(c.id);
        return (
          <button
            onClick={(e) => {
              e.stopPropagation();
              generateStabilityScore(c.id);
            }}
            disabled={generating}
            className="flex items-center gap-1 text-xs font-medium text-teal-600 dark:text-teal-300 hover:text-teal-700 disabled:opacity-60 disabled:cursor-wait whitespace-nowrap"
          >
            {generating ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Sparkles className="w-3 h-3" />
            )}
            {generating ? "Generating…" : "Generate"}
          </button>
        );
      }
      const label = stabilityLabelForScore(score);
      const tone = label === "Stable" ? "success" : label === "Some Movement" ? "warning" : "danger";
      return (
        <Badge tone={tone} size="sm" className="normal-case tracking-normal whitespace-nowrap">
          {label} · {score}
        </Badge>
      );
    },
  },
  {
    key: "relocation_verified",
    label: "Relocation — Verified",
    render: (c) => (
      <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
        {(c.recruiter_assessment?.["relocation_verified"] as string | undefined) ?? "—"}
      </span>
    ),
  },
  {
    key: "notice_verified",
    label: "Notice — Verified",
    render: (c) => (
      <span className="text-slate-500 dark:text-slate-400 truncate block max-w-[140px]">
        {(c.recruiter_assessment?.["notice_verified"] as string | undefined) ?? "—"}
      </span>
    ),
  },
  {
    key: "compensation_verified",
    label: "Compensation — Verified",
    render: (c) => (
      <span className="text-slate-500 dark:text-slate-400 truncate block max-w-[160px]">
        {(c.recruiter_assessment?.["compensation_verified"] as string | undefined) ?? "—"}
      </span>
    ),
  },
  {
    key: "red_flags",
    label: "Red Flags",
    render: (c) => {
      const flags = (c.recruiter_assessment?.["red_flags"] as string[] | undefined) ?? [];
      if (flags.length === 0) return <span className="text-xs text-slate-300">None</span>;
      return (
        <div className="flex flex-wrap gap-1 max-w-[200px]">
          {flags.map((f) => (
            <span key={f} className="text-xs bg-red-50 text-red-700 px-1.5 py-0.5 rounded-full whitespace-nowrap">
              {f}
            </span>
          ))}
        </div>
      );
    },
  },
];

const COLUMN_KEYS = COLUMN_DEFS.map((c) => c.key);

const DEFAULT_VISIBLE = new Set([
  "readiness",
  "role_fit",
  "profile_group",
  "created_at",
  "owner",
  "verification_level",
  "origin",
  "email",
  "phone",
  "current_fixed_ctc",
  "total_experience_years",
  "current_job_title",
  "current_employer",
  "category",
  "current_industry",
  "previous_industries",
  "current_location",
  "role_level",
  "role_type",
  "current_employment_status",
  "notice_period",
  "recommendation",
  "status",
  "resume",
  "stability_score",
]);

const STORAGE_KEY = "sa_candidates_columns_v1";

function loadPrefs(): { order: string[]; hidden: string[] } {
  const defaults = {
    order: COLUMN_KEYS,
    hidden: COLUMN_KEYS.filter((k) => !DEFAULT_VISIBLE.has(k)),
  };
  if (typeof window === "undefined") return defaults;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as { order: string[]; hidden: string[] };
    // Guard against a stale saved list missing newly-added columns.
    const missing = COLUMN_KEYS.filter((k) => !parsed.order.includes(k));
    return { order: [...parsed.order.filter((k) => COLUMN_KEYS.includes(k)), ...missing], hidden: parsed.hidden ?? [] };
  } catch {
    return defaults;
  }
}

export type MandateLink = { mandate_id: string; role_title: string; client_name: string; applied?: boolean; fit?: string | null; fit_reason?: string | null };
// The job a quick-apply person first applied to; more = other jobs they have since applied to.
export type SourceJob = MandateLink & { more: number };

export default function CandidatesTable({
  candidates,
  openMandates,
  teamMembers = [],
  mandateLinksByCandidate = {},
  sourceJobByCandidate = {},
  poolTiers = {},
  voiceIds = [],
  paidCalls = {},
  claimsByCandidate = {},
  lastCalls = {},
  callWhy = {},
  queue = null,
  totalCount,
  rangeStart,
  rangeEnd,
  isAdmin = false,
}: {
  candidates: CandidateRow[];
  openMandates: OpenMandate[];
  teamMembers?: TeamMember[];
  mandateLinksByCandidate?: Record<string, MandateLink[]>;
  sourceJobByCandidate?: Record<string, SourceJob>;
  /** Candidates on this page who are in the Talent Pool, with their tier. */
  poolTiers?: Record<string, "top" | "strong" | "watch">;
  /** Candidates on this page who added a voice note with an application. */
  voiceIds?: string[];
  paidCalls?: Record<string, PaidCall>;
  claimsByCandidate?: Record<string, RowClaims>;
  lastCalls?: Record<string, LastCall>;
  /** On the Call today queue: why each person is on it. */
  callWhy?: Record<string, string>;
  /** Set when a work queue is showing: the CSV export does not know about queues, so it is hidden. */
  queue?: string | null;
  // When provided (server knows the real filtered total, not just this
  // page's row count), the header switches from "N candidates" to
  // "Showing A-B of N candidates" so pagination doesn't look like truncation.
  totalCount?: number;
  rangeStart?: number;
  rangeEnd?: number;
  // Gates the Owner column's edit affordance -- reassignment is admin-only
  // now (a DB trigger also enforces this server-side either way).
  isAdmin?: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Carried onto each candidate's detail-page link so it can rebuild this
  // exact filtered list to offer prev/next navigation without a list --
  // see candidates/[id]/page.tsx.
  const fromQS = searchParams.toString();
  const supabase = createClient();
  const [order, setOrder] = useState<string[]>(COLUMN_KEYS);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [panelOpen, setPanelOpen] = useState(false);
  // The compact list is the default; the full spreadsheet-style table stays one click away.
  const [layout, setLayout] = useState<"list" | "table">("list");
  useEffect(() => {
    try {
      if (window.localStorage.getItem("sa_people_layout") === "table") setLayout("table");
    } catch {
      /* keep the list */
    }
  }, []);
  function chooseLayout(next: "list" | "table") {
    setLayout(next);
    setPanelOpen(false);
    try {
      window.localStorage.setItem("sa_people_layout", next);
    } catch {
      /* private window */
    }
  }
  const [ready, setReady] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const claimedSelected = [...selected].filter((id) => claimsByCandidate[id]?.claims.some((c) => !c.mine));
  const [waOpen, setWaOpen] = useState(false);
  const ratings = useProfileRatings();
  const [draggedKey, setDraggedKey] = useState<string | null>(null);
  const [generatingStability, setGeneratingStability] = useState<Set<string>>(new Set());
  const [summaryTooltip, setSummaryTooltip] = useState<{
    text: string;
    left: number;
    top?: number;
    bottom?: number;
  } | null>(null);

  function handleNameHover(e: MouseEvent<HTMLDivElement>, summary: string | null) {
    if (!summary) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const estTooltipHeight = 120;
    const tooltipWidth = 320;
    const spaceAbove = rect.top;
    const spaceBelow = window.innerHeight - rect.bottom;
    const showAbove = spaceAbove >= estTooltipHeight || spaceAbove > spaceBelow;

    let left = rect.left;
    const maxLeft = window.innerWidth - tooltipWidth - 12;
    if (left > maxLeft) left = Math.max(12, maxLeft);

    setSummaryTooltip({
      text: summary,
      left,
      top: showAbove ? undefined : rect.bottom + 6,
      bottom: showAbove ? window.innerHeight - rect.top + 6 : undefined,
    });
  }

  function handleNameLeave() {
    setSummaryTooltip(null);
  }
  const [mandatePopoverFor, setMandatePopoverFor] = useState<string | null>(null);
  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [chosenMandate, setChosenMandate] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMessage, setBulkMessage] = useState<string | null>(null);
  // "Send profile completion emails" used to fire immediately on click with
  // no way to see who'd actually get an email vs. get silently skipped
  // (anyone not Awaiting Input/Lead) until after the send -- a recruiter who
  // multi-selected a mixed batch had no way to sanity-check the blast list
  // first. Now shows the eligible/skipped breakdown and requires a second
  // confirm click.
  const [confirmingInvite, setConfirmingInvite] = useState(false);
  // Bulk "Ask details on WhatsApp": a preview of who would get what, then the send.
  const [askPlan, setAskPlan] = useState<{
    loading: boolean;
    error?: string;
    considered?: number;
    over?: number;
    window?: number;
    template?: number;
    skipped?: Record<string, number>;
    recipients?: { id: string; name: string; route: string; message: string }[];
  } | null>(null);
  const [askLeftOut, setAskLeftOut] = useState<Set<string>>(new Set());
  const [askSending, setAskSending] = useState(false);
  // "Add to group" -- saved candidate segments (see /candidates/groups),
  // modeled on Ceipal's Applicant Groups. Groups are fetched lazily only
  // once the picker actually opens, since most sessions never touch this.
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [existingGroups, setExistingGroups] = useState<{ id: string; name: string }[] | null>(null);
  const [groupsLoading, setGroupsLoading] = useState(false);
  const [chosenGroupId, setChosenGroupId] = useState("");
  const [newGroupName, setNewGroupName] = useState("");

  useEffect(() => {
    const prefs = loadPrefs();
    setOrder(prefs.order);
    setHidden(new Set(prefs.hidden));
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ order, hidden: Array.from(hidden) }));
  }, [order, hidden, ready]);

  const columnsByKey = useMemo(() => {
    const map = new Map<string, ColumnDef>();
    COLUMN_DEFS.forEach((c) => map.set(c.key, c));
    return map;
  }, []);

  const visibleColumns = order.filter((k) => !hidden.has(k)).map((k) => columnsByKey.get(k)!).filter(Boolean);

  function move(key: string, dir: -1 | 1) {
    setOrder((prev) => {
      const idx = prev.indexOf(key);
      const swapWith = idx + dir;
      if (swapWith < 0 || swapWith >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[swapWith]] = [next[swapWith], next[idx]];
      return next;
    });
  }

  function reorderTo(draggedKeyValue: string, targetKey: string) {
    if (draggedKeyValue === targetKey) return;
    setOrder((prev) => {
      const next = prev.filter((k) => k !== draggedKeyValue);
      const targetIdx = next.indexOf(targetKey);
      next.splice(targetIdx, 0, draggedKeyValue);
      return next;
    });
  }

  function toggle(key: string) {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function resetDefaults() {
    setOrder(COLUMN_KEYS);
    setHidden(new Set(COLUMN_KEYS.filter((k) => !DEFAULT_VISIBLE.has(k))));
  }

  function toggleRow(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected((prev) => (prev.size === candidates.length ? new Set() : new Set(candidates.map((c) => c.id))));
  }

  function clearSelection() {
    setSelected(new Set());
    setBulkMessage(null);
  }

  async function handleBulkDelete() {
    if (selected.size === 0) return;
    const confirmed = window.confirm(
      `Delete ${selected.size} candidate${selected.size === 1 ? "" : "s"}? This cannot be undone.`
    );
    if (!confirmed) return;
    setBulkBusy(true);
    setBulkMessage(null);
    const { error } = await supabase.from("candidates").delete().in("id", Array.from(selected));
    setBulkBusy(false);
    if (error) {
      setBulkMessage(`Failed to delete: ${error.message}`);
      return;
    }
    setSelected(new Set());
    router.refresh();
  }

  async function handleBulkMap() {
    if (!chosenMandate || selected.size === 0) return;
    setBulkBusy(true);
    setBulkMessage(null);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const rows = Array.from(selected).map((candidate_id) => ({
      candidate_id,
      mandate_id: chosenMandate,
      added_by: user?.id ?? null,
    }));
    const { error } = await supabase.from("candidate_mandate_links").upsert(rows, {
      onConflict: "candidate_id,mandate_id",
      ignoreDuplicates: true,
    });
    setBulkBusy(false);
    if (error) {
      setBulkMessage(`Failed to map: ${error.message}`);
      return;
    }
    setMapModalOpen(false);
    setChosenMandate("");
    setBulkMessage(`Mapped ${rows.length} candidate${rows.length === 1 ? "" : "s"} to the mandate.`);
    setSelected(new Set());
    router.refresh();
  }

  async function openGroupModal() {
    setGroupModalOpen(true);
    if (existingGroups !== null) return;
    setGroupsLoading(true);
    const { data } = await supabase.from("candidate_groups").select("id, name").order("name");
    setExistingGroups(data ?? []);
    setGroupsLoading(false);
  }

  // Adds the current selection to a group -- either an existing one picked
  // from the dropdown, or a brand-new one created inline (name typed into
  // the "or create new" field). ignoreDuplicates on the member insert means
  // re-adding someone already in the group is a harmless no-op rather than
  // a unique-constraint error.
  async function handleAddToGroup() {
    if (selected.size === 0) return;
    if (!chosenGroupId && !newGroupName.trim()) return;
    setBulkBusy(true);
    setBulkMessage(null);
    const {
      data: { user },
    } = await supabase.auth.getUser();

    let groupId = chosenGroupId;
    if (!groupId) {
      const { data: created, error: createError } = await supabase
        .from("candidate_groups")
        .insert({ name: newGroupName.trim(), created_by: user?.id ?? null })
        .select("id")
        .single();
      if (createError || !created) {
        setBulkBusy(false);
        setBulkMessage(`Failed to create group: ${createError?.message ?? "unknown error"}`);
        return;
      }
      groupId = created.id;
    }

    const rows = Array.from(selected).map((candidate_id) => ({
      group_id: groupId,
      candidate_id,
      added_by: user?.id ?? null,
    }));
    const { error } = await supabase.from("candidate_group_members").upsert(rows, {
      onConflict: "group_id,candidate_id",
      ignoreDuplicates: true,
    });
    setBulkBusy(false);
    if (error) {
      setBulkMessage(`Failed to add to group: ${error.message}`);
      return;
    }
    setGroupModalOpen(false);
    setChosenGroupId("");
    setNewGroupName("");
    setExistingGroups(null);
    setBulkMessage(`Added ${rows.length} candidate${rows.length === 1 ? "" : "s"} to the group.`);
    setSelected(new Set());
  }

  // Shared write path for every InlineSelectCell quick-edit -- same direct
  // supabase.from("candidates").update().eq("id", ...) pattern already used
  // by bulk delete/map above, then router.refresh() to pull the fresh row.
  async function updateField(id: string, field: string, value: unknown) {
    const { error } = await supabase.from("candidates").update({ [field]: value }).eq("id", id);
    if (error) {
      window.alert(`Couldn't save: ${error.message}`);
      return;
    }
    router.refresh();
  }

  // Owner reassignment goes through the admin-gated admin_reassign_candidate_owner
  // RPC instead of a raw column update -- a DB trigger now blocks a direct
  // client update to owner_id from anyone but an admin, so this is the only
  // path that still works (the owner cell itself is also hidden from
  // non-admins, see COLUMN_DEFS above, but this keeps the write path honest
  // even if called some other way).
  async function reassignOwner(id: string, newOwnerId: string | null) {
    const { error } = await supabase.rpc("admin_reassign_candidate_owner", {
      p_candidate_id: id,
      p_new_owner_id: newOwnerId,
    });
    if (error) {
      window.alert(`Couldn't reassign: ${error.message}`);
      return;
    }
    router.refresh();
  }

  // Role Level / Role Type live inside the segment_data jsonb column, not
  // as their own columns -- a direct .update({ role_level: value }) would
  // just fail (no such column), so this merges the one key into whatever
  // segment_data the row already had rather than overwriting the object.
  async function updateSegmentField(id: string, current: Record<string, unknown> | null, key: string, value: unknown) {
    const nextSegmentData = { ...(current ?? {}), [key]: value };
    const { error } = await supabase.from("candidates").update({ segment_data: nextSegmentData }).eq("id", id);
    if (error) {
      window.alert(`Couldn't save: ${error.message}`);
      return;
    }
    router.refresh();
  }

  // Bumping verification level stamps who verified it and when, so the
  // badge shown here (and later on the client shortlist / public passport)
  // is a dated claim rather than an undated "verified" toggle that quietly
  // goes stale -- the whole point of tiered verification per the audit.
  // Runs the same full-passport generation (career-timeline -> stability
  // score, AI summary, embedding refresh) as the candidate profile page's
  // "Generate" button and the auto-summarize cron -- see api/ai-summary,
  // which wraps generateAiPassportForCandidate. Exposed here so a
  // recruiter scanning the table can clear a "Not yet generated" cell on
  // the spot instead of opening the profile first.
  async function generateStabilityScore(id: string) {
    setGeneratingStability((prev) => new Set(prev).add(id));
    try {
      const res = await fetch("/api/ai-summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ candidateId: id }),
      });
      const data = await res.json();
      if (!res.ok) {
        window.alert(`Couldn't generate: ${data.error ?? "unknown error"}`);
        return;
      }
      router.refresh();
    } catch {
      window.alert("Couldn't generate: request failed");
    } finally {
      setGeneratingStability((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }

  async function updateVerification(id: string, level: number) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const { error } = await supabase
      .from("candidates")
      .update({
        verification_level: level,
        verified_at: new Date().toISOString(),
        verified_by: user?.id ?? null,
      })
      .eq("id", id);
    if (error) {
      window.alert(`Couldn't save: ${error.message}`);
      return;
    }
    router.refresh();
  }

  const inviteTargets = candidates.filter(
    (c) => selected.has(c.id) && (c.status === "awaiting_input" || c.status === "lead")
  );
  const inviteSkipped = selected.size - inviteTargets.length;

  const ASK_SKIP_TEXT: Record<string, string> = {
    nothing_missing: "nothing missing",
    no_phone: "no mobile number",
    opted_out: "opted out",
    staff: "team numbers",
    assistant_busy: "already being asked",
    recent: "asked in the last 30 days",
    no_template: "window closed and no template set up",
    no_email: "no email",
    claimed: "claimed by a teammate",
  };
  const skippedText = (s?: Record<string, number>) =>
    Object.entries(s ?? {})
      .map(([k, n]) => `${n} ${ASK_SKIP_TEXT[k] ?? k}`)
      .join(", ");

  async function previewAsk() {
    if (selected.size === 0) return;
    setBulkMessage(null);
    setConfirmingInvite(false);
    setAskPlan({ loading: true });
    try {
      const res = await fetch("/api/whatsapp/ask-bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ candidateIds: Array.from(selected), dryRun: true }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) setAskPlan({ loading: false, error: d.error ?? "Could not check these candidates." });
      else setAskPlan({ loading: false, considered: d.considered, over: d.over, window: d.window, template: d.template, skipped: d.skipped, recipients: d.recipients });
      setAskLeftOut(new Set());
    } catch {
      setAskPlan({ loading: false, error: "Network error. Try again." });
    }
  }

  async function sendAsk() {
    if (selected.size === 0 || askSending || !askPlan?.recipients?.some((r) => !askLeftOut.has(r.id))) return;
    setAskSending(true);
    try {
      const res = await fetch("/api/whatsapp/ask-bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ candidateIds: (askPlan?.recipients ?? []).filter((r) => !askLeftOut.has(r.id)).map((r) => r.id) }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) setBulkMessage(d.error ?? "That didn't work. Try again.");
      else {
        const sk = skippedText(d.skipped);
        setBulkMessage(
          `WhatsApp: ${d.sentWindow} asked in chat, ${d.sentTemplate} sent as template${d.failed ? `, ${d.failed} failed${d.error ? ` (${d.error})` : ""}` : ""}${sk ? `. Skipped: ${sk}` : ""}${d.over ? `. ${d.over} more were not included (20 per click), press again for them` : ""}.`
        );
      }
    } catch {
      setBulkMessage("Network error. Try again.");
    }
    setAskSending(false);
    setAskPlan(null);
  }

  async function handleBulkInvite() {
    if (selected.size === 0) return;
    const targets = inviteTargets;
    const skipped = inviteSkipped;
    if (targets.length === 0) {
      setConfirmingInvite(false);
      setBulkMessage("None of the selected candidates have an incomplete profile, so no invites were sent.");
      return;
    }
    setConfirmingInvite(false);
    setBulkBusy(true);
    setBulkMessage(null);
    let sent = 0;
    let failed = 0;
    for (const c of targets) {
      try {
        const res = await fetch("/api/send-invite", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ candidateId: c.id }),
        });
        if (res.ok) sent += 1;
        else failed += 1;
      } catch {
        failed += 1;
      }
    }
    setBulkBusy(false);
    setBulkMessage(
      `Sent ${sent} invite${sent === 1 ? "" : "s"}.` +
        (failed ? ` ${failed} failed.` : "") +
        (skipped ? ` ${skipped} skipped (not Awaiting Input).` : "")
    );
    setSelected(new Set());
    router.refresh();
  }

  return (
    <div className="overflow-visible">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-200/80 dark:border-slate-800 relative">
        <p className="text-[14px] text-slate-500 dark:text-slate-400">
          {typeof totalCount === "number" && typeof rangeStart === "number" && typeof rangeEnd === "number"
            ? `Showing ${totalCount === 0 ? 0 : rangeStart}–${rangeEnd} of ${totalCount} candidate${totalCount === 1 ? "" : "s"}`
            : `${candidates.length} candidate${candidates.length === 1 ? "" : "s"}`}
        </p>
        <div className="flex items-center gap-1">
          <label className="flex items-center gap-1.5 text-[13px] font-medium text-slate-500 dark:text-slate-400 px-2.5 py-1.5">
            Sort
            <select
              value={searchParams.get("sort") === "updated" ? "updated" : "created"}
              onChange={(e) => {
                const sp = new URLSearchParams(searchParams.toString());
                if (e.target.value === "updated") sp.set("sort", "updated");
                else sp.delete("sort");
                sp.delete("page");
                const q = sp.toString();
                router.push(q ? `/candidates?${q}` : "/candidates");
              }}
              className="rounded-md border border-slate-200 bg-white px-1.5 py-1 text-[13px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="created">Newest profiles</option>
              <option value="updated">Recently updated</option>
            </select>
          </label>
          {!queue && (
          <a
            href={`/api/export/candidates?${new URLSearchParams({
              ...(fromQS ? Object.fromEntries(new URLSearchParams(fromQS)) : {}),
              // Export used to always use a fixed default column set,
              // ignoring whatever the recruiter had actually customized the
              // table to show/hide/reorder via the columns panel (gap #7,
              // July 2026 audit). Pass the current visible order straight
              // through so the CSV matches what's on screen.
              cols: visibleColumns.map((c) => c.key).join(","),
            }).toString()}`}
            className="flex items-center gap-1.5 text-[13px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg px-2.5 py-1.5 transition-colors"
            title="Export the current filtered list as CSV, matching your customized columns"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </a>
          )}
          <span className="inline-flex overflow-hidden rounded-lg border border-slate-200 text-[13px] font-medium dark:border-slate-700">
            {(["list", "table"] as const).map((v) => (
              <button key={v} type="button" onClick={() => chooseLayout(v)} aria-pressed={layout === v} className={`px-2.5 py-1 capitalize ${layout === v ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900" : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"}`}>
                {v}
              </button>
            ))}
          </span>
          <button
            hidden={layout !== "table"}
            onClick={() => setPanelOpen((v) => !v)}
            className="flex items-center gap-1.5 text-[13px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg px-2.5 py-1.5 transition-colors"
          >
            <Settings2 className="w-3.5 h-3.5" /> Customize columns
          </button>
        </div>

        {panelOpen && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setPanelOpen(false)} />
            <div className="absolute right-4 top-11 z-50 w-72 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg p-3">
              <div className="flex items-center justify-between mb-2">
                <p className="text-[13px] font-semibold text-slate-800 dark:text-slate-200">Columns</p>
                <button onClick={() => setPanelOpen(false)} className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 dark:text-slate-300">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-xs text-slate-400 mb-2">
                Show/hide and reorder — saved to this browser only.
              </p>
              <div className="max-h-80 overflow-y-auto space-y-0.5">
                {order.map((key, i) => {
                  const col = columnsByKey.get(key);
                  if (!col) return null;
                  const isHidden = hidden.has(key);
                  return (
                    <div
                      key={key}
                      draggable
                      onDragStart={() => setDraggedKey(key)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (draggedKey) reorderTo(draggedKey, key);
                        setDraggedKey(null);
                      }}
                      onDragEnd={() => setDraggedKey(null)}
                      className={`flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-grab active:cursor-grabbing ${
                        isHidden ? "opacity-40" : ""
                      } ${draggedKey === key ? "opacity-30" : ""} hover:bg-slate-50 dark:hover:bg-slate-800/50 dark:bg-slate-800/50`}
                    >
                      <GripVertical className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                      <input
                        type="checkbox"
                        checked={!isHidden}
                        onChange={() => toggle(key)}
                        className="shrink-0"
                      />
                      <span className="text-[13px] text-slate-700 dark:text-slate-300 flex-1 truncate">{col.label}</span>
                      <button
                        onClick={() => move(key, -1)}
                        disabled={i === 0}
                        className="text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 disabled:opacity-20 shrink-0"
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => move(key, 1)}
                        disabled={i === order.length - 1}
                        className="text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 disabled:opacity-20 shrink-0"
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
              <button
                onClick={resetDefaults}
                className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 w-full"
              >
                <RotateCcw className="w-3 h-3" /> Reset to default
              </button>
            </div>
          </>
        )}
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 px-4 py-2.5 bg-teal-50 border-b border-teal-100">
          <p className="text-[13px] font-semibold text-teal-800">{selected.size} selected</p>
          {claimedSelected.length > 0 && (
            <p className="order-last w-full text-[13px] font-medium text-amber-800 dark:text-amber-300">
              {claimedSelected.length} of them {claimedSelected.length === 1 ? "is" : "are"} claimed by a teammate. Automatic WhatsApp skips them; emails and manual messages do not.{" "}
              <button type="button" onClick={() => setSelected((prev) => new Set([...prev].filter((id) => !claimedSelected.includes(id))))} className="font-semibold underline">Untick them</button>
            </p>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setWaOpen(true)}
            icon={<MessageCircle className="w-3.5 h-3.5" />}
            title="Manual: opens WhatsApp Web in your browser for each person with the message typed in. You press Send yourself. Nothing is sent automatically."
          >
            Send WhatsApp (opens browser)
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={previewAsk}
            disabled={bulkBusy || askSending || askPlan?.loading}
            icon={<MessageCircle className="w-3.5 h-3.5" />}
            title="Automatic: StaffAnchor's WhatsApp asks each selected person for what their profile is missing, in the chat if their 24-hour window is open or with the approved profile-details template if not. You see the count first. Meta charges per template message."
          >
            Ask details (auto, template)
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setConfirmingInvite(true)}
            disabled={bulkBusy}
            icon={bulkBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <SendIcon className="w-3.5 h-3.5" />}
          >
            Send profile completion emails
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setMapModalOpen(true)}
            disabled={bulkBusy || openMandates.length === 0}
            icon={<Link2 className="w-3.5 h-3.5" />}
            title={openMandates.length === 0 ? "No open mandates" : undefined}
          >
            Map with a mandate
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={openGroupModal}
            disabled={bulkBusy}
            icon={<FolderPlus className="w-3.5 h-3.5" />}
          >
            Add to group
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={handleBulkDelete}
            disabled={bulkBusy}
            icon={<Trash2 className="w-3.5 h-3.5" />}
            className="!bg-white dark:bg-slate-900 !text-red-600 ring-1 ring-red-200 hover:!bg-red-50"
          >
            Delete
          </Button>
          <button onClick={clearSelection} className="text-[13px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 ml-auto">
            Clear selection
          </button>
        </div>
      )}

      {confirmingInvite && (
        <div className="px-4 py-3 bg-amber-50 border-b border-amber-100 flex flex-wrap items-center gap-3">
          <p className="text-[13px] text-amber-900">
            {inviteTargets.length === 0 ? (
              <>None of the {selected.size} selected candidates have an incomplete profile -- nothing to send.</>
            ) : (
              <>
                Will email <span className="font-semibold">{inviteTargets.length}</span> candidate
                {inviteTargets.length === 1 ? "" : "s"} (Awaiting Input / Lead).
                {inviteSkipped > 0 && (
                  <span className="text-amber-700">
                    {" "}
                    {inviteSkipped} other{inviteSkipped === 1 ? "" : "s"} skipped -- already past that stage.
                  </span>
                )}
              </>
            )}
          </p>
          <div className="flex items-center gap-2 ml-auto">
            {inviteTargets.length > 0 && (
              <Button variant="secondary" size="sm" onClick={handleBulkInvite} disabled={bulkBusy}>
                {bulkBusy ? "Sending..." : `Send ${inviteTargets.length} email${inviteTargets.length === 1 ? "" : "s"}`}
              </Button>
            )}
            <button
              onClick={() => setConfirmingInvite(false)}
              className="text-[13px] text-amber-700 hover:text-amber-900"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {askPlan && (
        <div className="px-4 py-3 bg-emerald-50 border-b border-emerald-100 flex flex-wrap items-center gap-3">
          {askPlan.loading ? (
            <p className="text-[13px] text-emerald-900">Checking {Math.min(selected.size, 20)} candidates…</p>
          ) : askPlan.error ? (
            <p className="text-[13px] text-rose-700">{askPlan.error}</p>
          ) : (
            <p className="text-[13px] text-emerald-900">
              {(askPlan.window ?? 0) + (askPlan.template ?? 0) === 0 ? (
                <>Nobody to ask: {skippedText(askPlan.skipped) || "none eligible"}.</>
              ) : (
                <>
                  Will ask <span className="font-semibold">{(askPlan.window ?? 0) + (askPlan.template ?? 0)}</span> on WhatsApp:{" "}
                  <span className="font-semibold">{askPlan.window ?? 0}</span> in an open chat (free) and{" "}
                  <span className="font-semibold">{askPlan.template ?? 0}</span> as an approved template message (charged per message by Meta).
                  {skippedText(askPlan.skipped) && <span className="text-emerald-700"> Skipped: {skippedText(askPlan.skipped)}.</span>}
                  {(askPlan.over ?? 0) > 0 && <span className="text-emerald-700"> {askPlan.over} more selected are not included, 20 per click.</span>}
                </>
              )}
            </p>
          )}
          {!askPlan.loading && !askPlan.error && (askPlan.recipients?.length ?? 0) > 0 && (
            <details className="w-full" open>
              <summary className="cursor-pointer text-[13px] font-medium text-emerald-900">Review each message before it goes (untick to leave someone out)</summary>
              <ul className="mt-2 max-h-64 space-y-2 overflow-y-auto">
                {askPlan.recipients!.map((r) => (
                  <li key={r.id} className="rounded-lg bg-white/70 p-2 text-[13px] text-slate-800">
                    <label className="flex items-center gap-2 font-medium">
                      <input
                        type="checkbox"
                        checked={!askLeftOut.has(r.id)}
                        onChange={() => setAskLeftOut((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })}
                      />
                      {r.name} <span className="font-normal text-slate-500">· {r.route === "window" ? "open chat, free" : "approved template, charged"}</span>
                    </label>
                    <p className="mt-1 whitespace-pre-wrap pl-6 text-slate-600">{r.message}</p>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div className="flex items-center gap-2 ml-auto">
            {!askPlan.loading && !askPlan.error && (askPlan.window ?? 0) + (askPlan.template ?? 0) > 0 && (
              <Button variant="secondary" size="sm" onClick={sendAsk} disabled={askSending}>
                {askSending ? "Sending..." : `Send ${(askPlan.recipients ?? []).filter((r) => !askLeftOut.has(r.id)).length}`}
              </Button>
            )}
            <button onClick={() => setAskPlan(null)} className="text-[13px] text-emerald-800 hover:text-emerald-900">
              Cancel
            </button>
          </div>
        </div>
      )}

      {bulkMessage && (
        <div className="px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800">
          <p className="text-[13px] text-slate-500 dark:text-slate-400">{bulkMessage}</p>
        </div>
      )}

      {waOpen && <WhatsAppShareModal candidateIds={Array.from(selected)} onClose={() => setWaOpen(false)} />}

      {mapModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setMapModalOpen(false)}>
          <div className="bg-white dark:bg-slate-900 rounded-xl shadow-xl w-full max-w-sm p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 mb-1">Map {selected.size} candidate{selected.size === 1 ? "" : "s"} to a mandate</h3>
            <p className="text-[13px] text-slate-400 mb-3">They'll appear on that mandate's page, sourced stage.</p>
            <select
              value={chosenMandate}
              onChange={(e) => setChosenMandate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[14px] mb-3"
            >
              <option value="">Select an open mandate...</option>
              {openMandates.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.role_title} — {m.client_name}
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              <button
                onClick={() => setMapModalOpen(false)}
                className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 text-[14px] font-medium py-2"
              >
                Cancel
              </button>
              <button
                onClick={handleBulkMap}
                disabled={!chosenMandate || bulkBusy}
                className="flex-1 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[14px] font-medium py-2 disabled:opacity-50"
              >
                {bulkBusy ? "Mapping..." : "Map"}
              </button>
            </div>
          </div>
        </div>
      )}

      {groupModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setGroupModalOpen(false)}>
          <div className="bg-white dark:bg-slate-900 rounded-xl shadow-xl w-full max-w-sm p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 mb-1">
              Add {selected.size} candidate{selected.size === 1 ? "" : "s"} to a group
            </h3>
            <p className="text-[13px] text-slate-400 mb-3">
              Saved groups live under Candidates → Groups, for reusable segments you come back to.
            </p>
            {groupsLoading ? (
              <p className="text-[13px] text-slate-400 flex items-center gap-1.5 mb-3">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading groups...
              </p>
            ) : (
              <select
                value={chosenGroupId}
                onChange={(e) => {
                  setChosenGroupId(e.target.value);
                  if (e.target.value) setNewGroupName("");
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[14px] mb-2"
              >
                <option value="">Select an existing group...</option>
                {(existingGroups ?? []).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            )}
            <p className="text-xs text-slate-400 mb-1.5">or create a new one:</p>
            <input
              value={newGroupName}
              onChange={(e) => {
                setNewGroupName(e.target.value);
                if (e.target.value) setChosenGroupId("");
              }}
              placeholder="New group name"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[14px] mb-3"
            />
            <div className="flex gap-2">
              <button
                onClick={() => setGroupModalOpen(false)}
                className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 text-[14px] font-medium py-2"
              >
                Cancel
              </button>
              <button
                onClick={handleAddToGroup}
                disabled={(!chosenGroupId && !newGroupName.trim()) || bulkBusy}
                className="flex-1 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[14px] font-medium py-2 disabled:opacity-50"
              >
                {bulkBusy ? "Adding..." : "Add"}
              </button>
            </div>
          </div>
        </div>
      )}

      {layout === "list" ? (
        <CandidateList
          candidates={candidates}
          selected={selected}
          onToggle={toggleRow}
          onToggleAll={toggleAll}
          fromQS={fromQS}
          openMandates={openMandates}
          mandateLinksByCandidate={mandateLinksByCandidate}
          sourceJobByCandidate={sourceJobByCandidate}
          paidCalls={paidCalls}
          claimsByCandidate={claimsByCandidate}
          voiceIds={voiceIds}
          poolLabels={Object.fromEntries(Object.entries(poolTiers).map(([id, tier]) => [id, POOL_TIER_LABEL[tier]]))}
          lastCalls={lastCalls}
          callWhy={callWhy}
        />
      ) : (
      <div className="overflow-auto max-h-[calc(100vh-13rem)]">
        <table className="w-full text-[14px]">
          <thead className="bg-slate-50/80 dark:bg-slate-800/50 text-slate-400 text-xs font-medium uppercase tracking-wide">
            <tr>
              <th className="px-4 py-2.5 w-[52px] min-w-[52px] max-w-[52px] sticky left-0 top-0 z-30 bg-slate-50 dark:bg-slate-800">
                <input
                  type="checkbox"
                  checked={selected.size > 0 && selected.size === candidates.length}
                  onChange={toggleAll}
                  className="rounded accent-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-500/30 transition-shadow duration-200 ease-ros"
                />
              </th>
              <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap sticky left-[52px] top-0 z-30 w-[92px] min-w-[92px] max-w-[92px] bg-slate-50 dark:bg-slate-800">ID</th>
              <th className="text-left px-4 py-2.5 font-semibold whitespace-nowrap sticky left-[144px] top-0 z-30 bg-slate-50 dark:bg-slate-800 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">Name</th>
              {visibleColumns.map((col) => (
                <th
                  key={col.key}
                  className="text-left px-4 py-2.5 font-semibold whitespace-nowrap sticky top-0 z-20 bg-slate-50 dark:bg-slate-800/50"
                >
                  {col.label}
                </th>
              ))}
              <th className="px-4 py-2.5 sticky top-0 z-20 bg-slate-50 dark:bg-slate-800/50" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {candidates.map((c) => (
              <tr
                key={c.id}
                className={`group hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition-all duration-200 ease-ros ${
                  selected.has(c.id) ? "bg-teal-50/50 ring-1 ring-inset ring-teal-500/20" : ""
                }`}
              >
                <td className={`px-4 py-3 w-[52px] min-w-[52px] max-w-[52px] sticky left-0 z-10 ${selected.has(c.id) ? "bg-teal-50 dark:bg-slate-800" : "bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800"}`}>
                  <input
                    type="checkbox"
                    checked={selected.has(c.id)}
                    onChange={() => toggleRow(c.id)}
                    className="rounded accent-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-500/30 transition-shadow duration-200 ease-ros"
                  />
                </td>
                <td
                  className={`px-3 py-3 sticky left-[52px] z-10 w-[92px] min-w-[92px] max-w-[92px] whitespace-nowrap text-[13px] font-mono text-slate-400 dark:text-slate-500 ${selected.has(c.id) ? "bg-teal-50 dark:bg-slate-800" : "bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800"}`}
                  title="Candidate number — reference this in internal discussions"
                >
                  {c.candidate_number != null ? `C-${String(c.candidate_number).padStart(6, "0")}` : "—"}
                </td>
                <td className={`px-4 py-3 sticky left-[144px] ${mandatePopoverFor === c.id ? "z-40" : "z-10"} shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)] ${selected.has(c.id) ? "bg-teal-50 dark:bg-slate-800" : "bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800"}`}>
                  <div
                    className="relative flex items-center gap-1 whitespace-nowrap"
                    onMouseEnter={(e) => handleNameHover(e, c.ai_summary)}
                    onMouseLeave={handleNameLeave}
                  >
                    <Link
                      href={fromQS ? `/candidates/${c.id}?from=${encodeURIComponent(fromQS)}` : `/candidates/${c.id}`}
                      className="flex items-center gap-3"
                    >
                      {/* One calm, neutral avatar treatment for everyone --
                          category is already its own column, so color-coding
                          the avatar too was pure noise, not signal (10 rows,
                          10 different gradient hues, no consistent meaning
                          a recruiter could actually read at a glance). */}
                      <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 ring-1 ring-slate-200/60 flex items-center justify-center text-xs font-semibold text-slate-600 dark:text-slate-400 shrink-0">
                        {initialsFor(c.full_name)}
                      </div>
                      <p className="text-[15px] font-medium text-slate-900 dark:text-slate-100 group-hover:text-teal-600 transition-all duration-200 ease-ros truncate whitespace-nowrap">
                        {c.full_name}
                      </p>
                    </Link>
                    <ClaimChips row={claimsByCandidate[c.id]} className="ml-1 max-w-[280px]" />
                    <ProfileRatingBadge row={ratings.get(c.id)} />
                    {paidCalls[c.id] && (
                      <span className="ml-1 inline-flex shrink-0">
                        <PaidCallBadge call={paidCalls[c.id]} compact />
                      </span>
                    )}
                    {voiceIds.includes(c.id) && (
                      <span className="ml-1 inline-flex shrink-0 text-teal-600" title="Sent a voice note (on WhatsApp or with an application)" aria-label="Has a voice note">
                        <Mic className="h-3.5 w-3.5" />
                      </span>
                    )}
                    {poolTiers[c.id] && (
                      <span className={`ml-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${POOL_TIER_PILL[poolTiers[c.id]]}`} title="In the Talent Pool">
                        <Star className="h-3 w-3" /> {POOL_TIER_LABEL[poolTiers[c.id]]}
                      </span>
                    )}
                    {(mandateLinksByCandidate[c.id] ?? []).length > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setMandatePopoverFor(mandatePopoverFor === c.id ? null : c.id);
                        }}
                        className="absolute -top-1.5 left-4 flex items-center justify-center w-4 h-4 rounded-full bg-teal-600 text-white text-xs font-semibold shadow-sm hover:bg-teal-500 transition-colors duration-200 ease-ros"
                        title="Mandates this candidate is linked to"
                      >
                        {(mandateLinksByCandidate[c.id] ?? []).length}
                      </button>
                    )}
                    {mandatePopoverFor === c.id && (
                      <div
                        className="absolute z-30 top-full left-0 mt-1 w-64 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-2"
                        onMouseLeave={() => setMandatePopoverFor(null)}
                      >
                        <p className="text-xs font-medium text-slate-400 uppercase tracking-wide px-1.5 pb-1">
                          Applied / linked to
                        </p>
                        {(mandateLinksByCandidate[c.id] ?? []).map((m) => (
                          <Link
                            key={m.mandate_id}
                            href={`/mandates/${m.mandate_id}`}
                            className="block rounded-md px-1.5 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 dark:bg-slate-800/50"
                          >
                            <p className="text-[13px] font-medium text-slate-800 dark:text-slate-200 truncate">{m.role_title}</p>
                            <p className="text-xs text-slate-400 truncate">{m.client_name}</p>
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                </td>
                {visibleColumns.map((col) => (
                  <td key={col.key} className="px-4 py-3">
                    {col.render(c, {
                      updateField,
                      reassignOwner,
                      isAdmin,
                      updateSegmentField,
                      updateVerification,
                      teamMembers,
                      sourceJobByCandidate,
                      generateStabilityScore,
                      generatingStability,
                    })}
                  </td>
                ))}
                <td className="px-4 py-3 text-right">
                  <Link
                    href={fromQS ? `/candidates/${c.id}?from=${encodeURIComponent(fromQS)}` : `/candidates/${c.id}`}
                    className="opacity-0 group-hover:opacity-100 transition-all duration-200 ease-ros inline-flex items-center gap-1 text-[13px] text-teal-600 font-medium whitespace-nowrap"
                  >
                    View <ArrowUpRight className="w-3 h-3" />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}

      {candidates.length === 0 && (
        <EmptyState
          className="border-0 shadow-none py-16"
          title="No candidates match these filters"
          action={
            <Link href="/candidates" className="text-[14px] text-teal-600 hover:underline">
              Clear filters
            </Link>
          }
        />
      )}

      {summaryTooltip && (
        <div
          className="fixed z-50 w-80 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-[13px] leading-relaxed text-slate-500 dark:text-slate-400 shadow-lg pointer-events-none"
          style={{ left: summaryTooltip.left, top: summaryTooltip.top, bottom: summaryTooltip.bottom }}
        >
          <p className="mb-1 text-xs font-medium uppercase tracking-wide text-teal-600">AI summary</p>
          {summaryTooltip.text}
        </div>
      )}
    </div>
  );
}
