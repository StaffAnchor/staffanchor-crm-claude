"use client";

import type { ClaimInfo } from "@/lib/claims";
import { ClaimChip } from "./claim-bar";
import { claimRowTint } from "@/components/claims/claim-chips";
import PaidCallBadge from "@/components/paid-call-badge";
import type { PaidCall } from "@/lib/paid-calls";
import ContactGuard from "@/components/claims/contact-guard";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Mic, ChevronDown, ChevronUp, GraduationCap, Mail, MessageCircle, MoreHorizontal, PanelRightClose, PanelRightOpen, Phone } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { passReasonLabel } from "@/lib/pass-reasons";
import { STAGES, applyStageChange, rejectionReasonLabel, type Stage, type StageSource } from "@/lib/mandate-stage";
import type { MandateCandidateRow } from "./candidate-row";
import type { MandateScreeningContext } from "./mandate-screening-panel";
import type { ApplicationAnswer } from "./application-answers-quick-view";
import MandateRejectModal from "./mandate-reject-modal";
import { VoiceChip, voiceChipClass } from "@/components/voice-chip";
import { AI_CALL_CHIP, type AiCallInfo } from "@/lib/voice/ai-call-info";
import AiCallCard from "./ai-call-card";
import NextStep, { ReviewHistory } from "./next-step";
import OfferIntentBanner from "./offer-intent-banner";
import { JOURNEY, stageLook } from "@/lib/stage-look";
import { wasAssigned, isYourTurn, okCls, turnText, type Reviewer } from "@/lib/needs-ok";
import PlacedDateModal from "./placed-date-modal";
import PullBackDialog from "./pull-back-dialog";
import { errorText, isNotClientReady, markSharedOffline } from "@/lib/shared-offline";
import DropDialog from "@/components/placements/drop-dialog";
import { withinGuarantee } from "@/lib/placements/drops";
import { CAN_PULL_BACK, pullBackFromClient } from "@/lib/pull-back";
import { ConfirmDetailsPanel } from "./confirm-details-modal";
import MandateBulkActionsBar from "./mandate-bulk-actions-bar";
import PipelineWhatsApp from "./pipeline-whatsapp";
import { SkillsStrip } from "@/components/candidate-facts-strip";
import ResumePreview from "../../candidates/[id]/resume-preview";
import { leadSourceOf } from "@/lib/lead-source";
import { FactTile } from "@/components/pipeline-ui";
import { blockerSummary, blockerWord, payWarning, plainGap, tidyName, tidyNotice, tidyPlace } from "@/lib/display";
import { readMemory } from "@/lib/call-memory";
import { allConcerns, mustChecks, profileConcerns, type MustStatus } from "@/lib/role-checks";
import MustTicks from "./must-ticks";
import StillNeeded from "./still-needed";
import CareerStrip from "./career-strip";
import ClientWhatsApp from "./client-whatsapp";

// What the voice agent wrote onto the profile on its last call (it fills blanks only; a recruiter still confirms).
const aiFilledOf = (seg: unknown): string[] => {
  const v = (seg as { voice_collected?: { fields?: unknown } } | null | undefined)?.voice_collected?.fields;
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
};
const STAGE_ORDER = STAGES.reduce<Record<string, number>>((acc, s, i) => ({ ...acc, [s]: i }), {});
const DONE = ["rejected", "pulled_back"];
const GROUPS = [
  { rank: 0, key: "strong", label: "Strong fit" },
  { rank: 1, key: "reservations", label: "Fit with reservations" },
  { rank: 2, key: "unread", label: "Needs a call" },
  { rank: 3, key: "notfit", label: "Not a fit" },
];

const MUST_MARK: Record<MustStatus, { mark: string; word: string; cls: string }> = {
  met: { mark: "✓", word: "Met", cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" },
  partial: { mark: "~", word: "Partly", cls: "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300" },
  not_met: { mark: "✕", word: "Not met", cls: "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300" },
  ask: { mark: "?", word: "Not known", cls: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" },
};

const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "");

// The same pipeline as the Table and Board, laid out one person per card: who they are on the left, last jobs and degree in the
// middle, the fit read and the actions on the right. Every stage pill above the list works here as it does everywhere else.
const stabilityRead = (n: number) => (n >= 70 ? { word: "Stable", cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" } : n >= 50 ? { word: "Some job hopping", cls: "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300" } : { word: "Frequent job changes", cls: "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300" });
const initialsOf = (name: string) => name.split(/\s+/).filter((w) => w.replace(/\./g, "").length > 0).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
const fitRing = (rec: string | undefined) => (rec === "Strong Fit" ? "bg-emerald-100 text-emerald-800 ring-emerald-400 dark:bg-emerald-950 dark:text-emerald-200" : rec === "Not a Fit" ? "bg-rose-100 text-rose-700 ring-rose-300 dark:bg-rose-950 dark:text-rose-200" : rec === "Fit with Reservations" ? "bg-amber-100 text-amber-900 ring-amber-300 dark:bg-amber-950 dark:text-amber-200" : "bg-slate-100 text-slate-600 ring-slate-300 dark:bg-slate-800 dark:text-slate-300");

// The few things a recruiter must not miss on a card: who rejected and why, what the client said, stability, and any voice note.
function KeyFacts({ l, voice, wa }: { l: MandateCandidateRow; voice?: { url: string; seconds: number | null; transcript: string | null; at: string; thisRole: boolean; role: string | null }; wa?: { id: string; at: string; count: number } }) {
  const c = l.candidate;
  const stab = c.stability_score != null ? Math.round(Number(c.stability_score)) : null;
  const sr = stab != null ? stabilityRead(stab) : null;
  const clientPassed = l.client_feedback === "not_interested" || !!l.client_pass_reason;
  const rejectedByClient = l.stage === "rejected" && (l.stage_source === "client_relayed" || clientPassed);
  const clientReason = passReasonLabel(l.client_pass_reason) ?? (l.rejection_category ? rejectionReasonLabel("client_relayed", l.rejection_category) : null);
  const ourReason = l.rejection_category ? rejectionReasonLabel("recruiter", l.rejection_category) : null;
  const when = l.client_decision_at ?? l.stage_updated_at;
  const dateText = when ? new Date(when).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : null;
  const hasAnything = l.stage === "rejected" || !!l.client_feedback || voice;
  if (!hasAnything) return null;
  return (
    <div className="space-y-2.5">
      {l.stage === "rejected" && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4 dark:border-rose-900 dark:bg-rose-950/30">
          <p className="text-[12px] font-medium uppercase tracking-wide text-rose-700 dark:text-rose-300">{rejectedByClient ? "Rejected by the client" : "Rejected by us"}{dateText ? ` · ${dateText}` : ""}{l.rejected_from_stage ? ` · was at ${l.rejected_from_stage.replace(/_/g, " ")}` : ""}</p>
          <p className="mt-1 text-[15px] font-semibold text-slate-900 dark:text-slate-100">{(rejectedByClient ? clientReason ?? ourReason : ourReason ?? clientReason) ?? "No reason was recorded"}</p>
          {(l.client_pass_note || l.rejection_reason) && <p className="mt-1 text-[14px] leading-relaxed text-slate-700 dark:text-slate-300">{l.client_pass_note ? `Client note: \u201c${l.client_pass_note}\u201d` : l.rejection_reason}</p>}
          {l.client_pass_note && l.rejection_reason && l.rejection_reason !== l.client_pass_note && <p className="mt-1 text-[13px] text-slate-500">{l.rejection_reason}</p>}
        </div>
      )}
      {l.stage !== "rejected" && l.client_feedback && (
        <div className={`rounded-2xl border p-4 ${clientPassed ? "border-rose-200 bg-rose-50/70 dark:border-rose-900 dark:bg-rose-950/30" : "border-emerald-200 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/30"}`}>
          <p className={`text-[12px] font-medium uppercase tracking-wide ${clientPassed ? "text-rose-700 dark:text-rose-300" : "text-emerald-700 dark:text-emerald-300"}`}>{l.client_feedback === "not_interested" ? "Client passed" : l.client_feedback === "interview_requested" ? "Client wants an interview" : "Client shortlisted"}{dateText ? ` · ${dateText}` : ""}</p>
          {clientPassed && <p className="mt-1 text-[15px] font-semibold text-slate-900 dark:text-slate-100">{clientReason ?? "No reason given"}</p>}
          {(l.client_pass_note || l.client_note) && <p className="mt-1 text-[14px] text-slate-700 dark:text-slate-300">&ldquo;{l.client_pass_note ?? l.client_note}&rdquo;</p>}
        </div>
      )}
      {voice && (
        <div className="rounded-2xl border border-teal-200 bg-teal-50/70 p-4 dark:border-teal-900 dark:bg-teal-950/30">
          <p className="flex items-center gap-1.5 text-[12px] font-medium uppercase tracking-wide text-teal-800 dark:text-teal-200"><Mic className="h-3.5 w-3.5" /> {voice.thisRole ? "Why they say they suit this role" : `Voice note from another role${voice.role ? `: ${voice.role}` : ""}`}{voice.seconds ? ` · ${voice.seconds}s` : ""}</p>
          <audio data-voice controls preload="none" src={voice.url} className="mt-2 h-10 w-full" />
          {voice.transcript ? <p className="mt-2 text-[14px] leading-relaxed text-slate-700 dark:text-slate-200">&ldquo;{voice.transcript}&rdquo; <span className="text-[12px] text-slate-400">English text, translated if needed</span></p> : <p className="mt-2 text-[13px] text-slate-400">Written version still being prepared.</p>}
        </div>
      )}
    </div>
  );
}

export type PipelineSort = "next" | "fit" | "new" | "old";

export default function MandateCandidatesCards({
  rows: initialRows,
  sort = "fit",
  mandateContext,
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
  byTurn = false,
  reviews = false,
  tools,
  toolbar,
  roleReviewer = null,
  viewerId = null,
}: {
  initialPerson?: string;
  needsOk?: boolean;
  reviewers?: Reviewer[];
  recruiters?: Reviewer[];
  staff?: Record<string, string>;
  // The shortlist is grouped by whose turn it is, not by fit.
  byTurn?: boolean;
  reviews?: boolean;
  tools?: React.ReactNode;
  // Icon buttons that sit in the list header beside the search box.
  toolbar?: React.ReactNode;
  roleReviewer?: string | null;
  viewerId?: string | null;
  rows: MandateCandidateRow[];
  sort?: PipelineSort;
  mandateContext: MandateScreeningContext & { [key: string]: unknown };
  applicationAnswersByCandidate?: Record<string, ApplicationAnswer[]>;
  resumeSignedUrlByCandidate?: Record<string, string>;
  voiceByCandidate?: Record<string, { url: string; seconds: number | null; transcript: string | null; at: string; thisRole: boolean; role: string | null }>;
  waVoiceByCandidate?: Record<string, { id: string; at: string; count: number }>;
  aiCallByCandidate?: Record<string, AiCallInfo>;
  /** Calls this person already saved in the last day (candidate id → note), loaded with the page so a reload remembers them. */
  savedCallByCandidate?: Record<string, string>;
  claimsByCandidate?: Record<string, ClaimInfo>;
  paidByCandidate?: Record<string, PaidCall>;
  // When the last call ended in "call later", the time promised.
  callBackByCandidate?: Record<string, string>;
  isAdmin?: boolean;
}) {
  const router = useRouter();
  const supabase = createClient();
  const [rows, setRows] = useState(initialRows);
  // One note per person, shared by the Overview "On the call" block and the Call & details tab, so a call is written up once.
  const [callNotes, setCallNotes] = useState<Record<string, string>>({});
  // Starts from the calls already saved today (loaded with the page) and grows as calls are saved here; the server accepts "add to the call" for the same last-24-hours window.
  const [savedCalls, setSavedCalls] = useState<Record<string, string>>(savedCallByCandidate);
  const savedNoteOf = (cid: string) => savedCalls[cid] ?? null;
  const sharedNoteFor = (cid: string) => ({
    note: callNotes[cid] ?? "",
    setNote: (v: string | ((n: string) => string)) => setCallNotes((prev) => ({ ...prev, [cid]: typeof v === "function" ? v(prev[cid] ?? "") : v })),
    saved: savedNoteOf(cid),
    onSaved: (n: string) => setSavedCalls((prev) => ({ ...prev, [cid]: n })),
  });
  const [seen, setSeen] = useState(initialRows);
  if (seen !== initialRows) {
    setSeen(initialRows);
    setRows(initialRows);
  }
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [now] = useState(() => Date.now());
  const [q, setQ] = useState("");
  const [activeId, setActiveId] = useState<string | null>(initialPerson ?? null);
  const [askedFor, setAskedFor] = useState(initialPerson ?? null);
  if ((initialPerson ?? null) !== askedFor) {
    setAskedFor(initialPerson ?? null);
    if (initialPerson) setActiveId(initialPerson);
  }
  const [tab, setTab] = useState<"overview" | "details" | "share" | "answers">("overview");
  const [mobileOpen, setMobileOpen] = useState(!!initialPerson);
  const [moreFacts, setMoreFacts] = useState(false);
  const [wide, setWide] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [readiness, setReadiness] = useState<Record<string, string[]>>({});
  const [rejectRow, setRejectRow] = useState<MandateCandidateRow | null>(null);
  const [pullRow, setPullRow] = useState<MandateCandidateRow | null>(null);
  const [dropRow, setDropRow] = useState<MandateCandidateRow | null>(null);
  // Placed needs the joining date, so choosing it opens this small window first.
  const [dojRow, setDojRow] = useState<MandateCandidateRow | null>(null);
  const [busy, setBusy] = useState(false);
  const mandateId = mandateContext.mandateId as string;
  const label = `${mandateContext.role_title as string} — ${mandateContext.client_name as string}`;
  // What the role asks for, so the skills that match it are marked on every card.
  const roleText = [mandateContext.role_title as string, ...(((mandateContext.must_haves as string[] | undefined) ?? []).slice(0, 8))].filter(Boolean).join(" ");

  const toggle = (set: Set<string>, id: string) => (set.has(id) ? new Set([...set].filter((x) => x !== id)) : new Set(set).add(id));

  async function refreshReadiness(linkIds?: string[]) {
    const ids = linkIds ?? rows.filter((r) => !r.in_shortlist).map((r) => r.id);
    if (ids.length === 0) return;
    const { data } = await supabase.rpc("client_share_blockers_bulk_links", { p_link_ids: ids });
    if (data && typeof data === "object") setReadiness((prev) => ({ ...prev, ...(data as Record<string, string[]>) }));
  }
  useEffect(() => {
    // Load once on mount: the readiness list comes from the database, not from props.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshReadiness();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function markViewed(row: MandateCandidateRow) {
    if (row.viewed_at) return;
    setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, viewed_at: new Date().toISOString() } : r)));
    const {
      data: { user },
    } = await supabase.auth.getUser();
    await supabase.from("candidate_mandate_links").update({ viewed_at: new Date().toISOString(), viewed_by: user?.id ?? null }).eq("id", row.id).is("viewed_at", null);
  }

  async function move(row: MandateCandidateRow, newStage: Stage, source: StageSource = "recruiter", extra: { rejectionCategory?: string; rejectionReason?: string; dateOfJoining?: string } = {}): Promise<boolean> {
    setBusy(true);
    setMessage(null);
    try {
      await applyStageChange(supabase, {
        linkId: row.id,
        candidateId: row.candidate.id,
        mandateId,
        candidateName: row.candidate.full_name,
        mandateLabel: label,
        previousStage: row.stage,
        newStage,
        source,
        existingDateOfJoining: row.date_of_joining,
        ...extra,
      });
      setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, stage: newStage, stage_source: source, ...(newStage === "rejected" ? { rejection_category: extra.rejectionCategory ?? null, rejection_reason: extra.rejectionReason ?? null } : {}) } : r)));
      router.refresh();
      return true;
    } catch (e) {
      setMessage({ type: "error", text: isNotClientReady(e) ? `${row.candidate.full_name} was never put in front of the client in the portal. If you shared their profile yourself, open More actions on their row and choose "I shared them myself", then change the stage.` : errorText(e, "Failed to update stage.") });
    } finally {
      setBusy(false);
    }
    return false;
  }

  // Shortlisting is "put in front of the client": the flag and the stage move together, and missing details open the confirm window.
  async function shortlist(row: MandateCandidateRow): Promise<boolean> {
    setMessage(null);
    const { error } = await supabase.from("candidate_mandate_links").update({ in_shortlist: true }).eq("id", row.id);
    if (error) {
      if (error.message.includes("NOT_CLIENT_READY")) {
        await refreshReadiness([row.id]);
        setActiveId(row.id);
        setTab("details");
        setMobileOpen(true);
        setMessage({ type: "error", text: `${row.candidate.full_name}: finish the call and details first, then share.` });
      } else {
        setMessage({ type: "error", text: error.message.replace(/^NEEDS_OK:\s*/, "") });
      }
      return false;
    }
    setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, in_shortlist: true } : r)));
    if ((STAGE_ORDER[row.stage] ?? 0) < STAGE_ORDER["submitted"]) await move(row, "submitted");
    setMessage({ type: "success", text: `${row.candidate.full_name} is now visible to the client.` });
    router.refresh();
    return true;
  }

  function pickStage(row: MandateCandidateRow, next: Stage) {
    if (next === row.stage) return;
    if (row.stage === "placed" && (next === "rejected" || next === "pulled_back") && withinGuarantee(row.date_of_joining)) return setDropRow(row);
    if (next === "rejected") return setRejectRow(row);
    if (next === "placed" && !row.date_of_joining) return setDojRow(row);
    if (next === "submitted" && !row.in_shortlist && (STAGE_ORDER[row.stage] ?? 0) < STAGE_ORDER["submitted"]) return void shortlist(row);
    void move(row, next);
  }


  const recOf = (l: MandateCandidateRow) => l.match_assessment?.recommendation;
  const rankOf = (l: MandateCandidateRow) => (DONE.includes(l.stage) ? 3 : recOf(l) === "Strong Fit" ? 0 : recOf(l) === "Fit with Reservations" ? 1 : recOf(l) === "Not a Fit" ? 3 : 2);
  const needle = q.trim().toLowerCase();
  const searched = needle ? rows.filter((l) => [l.candidate.full_name, l.candidate.current_employer, l.candidate.current_job_title, l.candidate.current_location].filter(Boolean).join(" ").toLowerCase().includes(needle)) : rows;
  // Best fit groups people by the fit read. Newest and oldest are one list by the day they came onto this role.
  const addedAt = (l: MandateCandidateRow) => (l.created_at ? Date.parse(l.created_at) : 0);
  // Whoever is still waiting for the call they paid for comes first, under every sort, until someone has spoken to them.
  const owedCall = (l: MandateCandidateRow) => !!paidByCandidate[l.candidate.id] && paidByCandidate[l.candidate.id].state !== "called";
  const dueAt = (l: MandateCandidateRow) => Date.parse(paidByCandidate[l.candidate.id]?.due ?? "") || 0;
  const owed = searched.filter(owedCall).sort((a, b) => dueAt(a) - dueAt(b));
  const others = searched.filter((l) => !owedCall(l));
  const isReviewer = isAdmin || reviewers.some((r) => r.id === viewerId);
  // Next action: who to deal with first, read from the calls, messages and replies already recorded.
  const nextGroups = () => {
    const at = now;
    const buckets = [
      { rank: 30, key: "callback", label: "Call back now" },
      { rank: 31, key: "chase", label: "Client silent for 3 days" },
      { rank: 32, key: "strongnew", label: "Strong fit, not contacted" },
      { rank: 33, key: "tocall", label: "Not contacted yet" },
      { rank: 34, key: "touched", label: "In touch" },
      { rank: 35, key: "waitingok", label: "Waiting for an answer" },
      { rank: 36, key: "client", label: "With client" },
      { rank: 37, key: "notfit", label: "Not a fit" },
      { rank: 38, key: "closed", label: "Closed" },
    ];
    const bucketOf = (l: MandateCandidateRow) => {
      if (DONE.includes(l.stage)) return "closed";
      if (l.in_shortlist || (STAGE_ORDER[l.stage] ?? 0) >= STAGE_ORDER["submitted"]) {
        const silent = l.stage === "submitted" && !l.client_feedback && !!l.stage_updated_at && at - Date.parse(l.stage_updated_at) > 3 * 86_400_000;
        return silent ? "chase" : "client";
      }
      const back = callBackByCandidate[l.candidate.id];
      if (back && Date.parse(back) <= at) return "callback";
      if (l.ok_status === "waiting") return "waitingok";
      const touched = !!claimsByCandidate[l.candidate.id]?.touchedByAnyone;
      if (recOf(l) === "Not a Fit" && !touched) return "notfit";
      if (touched) return "touched";
      return recOf(l) === "Strong Fit" ? "strongnew" : "tocall";
    };
    return buckets
      .map((b) => ({ ...b, rows: others.filter((l) => bucketOf(l) === b.key).sort((x, y) => (y.match_score ?? -1) - (x.match_score ?? -1) || addedAt(y) - addedAt(x)) }))
      .filter((b) => b.rows.length > 0);
  };
  const sorted =
    sort === "next"
      ? nextGroups()
      : sort === "fit"
      ? GROUPS.map((g) => ({ ...g, rows: others.filter((l) => rankOf(l) === g.rank).sort((a, b) => (b.match_score ?? -1) - (a.match_score ?? -1)) })).filter((g) => g.rows.length > 0)
      : others.length
        ? [{ rank: -1, key: "all", label: "Everyone", rows: [...others].sort((a, b) => (sort === "new" ? addedAt(b) - addedAt(a) : addedAt(a) - addedAt(b))) }]
        : [];
  const isOwnPick = (l: MandateCandidateRow) => !l.ok_status && reviewers.some((r) => r.id === l.shortlisted_by);
  const onlyName = (ids: (string | null)[], many: string) => {
    const set = [...new Set(ids.map((id) => staff[id ?? ""]).filter(Boolean))];
    return set.length === 1 ? set[0] : many;
  };
  const turnGroups = () => {
    const waiting = others.filter((l) => l.ok_status === "waiting" && !l.in_shortlist);
    const withRecruiter = others.filter((l) => (l.ok_status === "check" || l.ok_status === "ok") && !l.in_shortlist);
    const own = others.filter((l) => isOwnPick(l) && !l.in_shortlist);
    const placed = new Set([...waiting, ...withRecruiter, ...own].map((l) => l.id));
    return [
      { rank: 10, key: "review", label: `Waiting for ${onlyName(waiting.map((l) => l.ok_reviewer), "a reviewer")}`, rows: waiting },
      { rank: 11, key: "recruiter", label: `With ${onlyName(withRecruiter.map((l) => l.ok_asked_by), "recruiters")}`, rows: withRecruiter },
      { rank: 12, key: "own", label: `${onlyName(own.map((l) => l.shortlisted_by), "Reviewers")}'s own picks`, rows: own },
      { rank: 13, key: "rest", label: "Not reviewed", rows: others.filter((l) => !placed.has(l.id)) },
    ].filter((g) => g.rows.length > 0);
  };
  const isShared = (l: MandateCandidateRow) => l.in_shortlist || (STAGE_ORDER[l.stage] ?? 0) >= STAGE_ORDER["submitted"];
  const answerOf = (l: MandateCandidateRow) =>
    DONE.includes(l.stage) ? { rank: 24, label: "Rejected", cls: okCls.no }
    : isShared(l) ? { rank: 23, label: "Shared with client", cls: okCls.ok }
    : l.ok_status === "waiting" ? { rank: 20, label: "Waiting for an answer", cls: okCls.waiting }
    : l.ok_status === "check" ? { rank: 21, label: "To check", cls: okCls.check }
    : l.ok_status === "ok" ? { rank: 22, label: wasAssigned(l) ? "Assigned" : "Go ahead", cls: okCls.ok }
    : { rank: 25, label: "Closed", cls: okCls.no };
  const reviewGroups = () =>
    [20, 21, 22, 23, 24, 25]
      .map((rank) => {
        const people = searched.filter((l) => answerOf(l).rank === rank);
        return { rank, key: `answer-${rank}`, label: people.length ? answerOf(people[0]).label : "", rows: people };
      })
      .filter((g) => g.rows.length > 0);
  // Only what someone wrote: the tag already says what happened.
  const lastNote = (l: MandateCandidateRow) => {
    if (DONE.includes(l.stage) && l.rejection_reason) return `Reason: ${l.rejection_reason}`;
    const e = [...(l.ok_thread ?? [])].reverse().find((x) => x.note);
    return e ? `${e.name?.split(" ")[0] ?? "Someone"}: ${e.note}` : "";
  };
  // Whoever is waiting on the person looking sits at the top, under every sort.
  const yourTurn = reviews ? [] : others.filter((l) => isYourTurn(l, { id: viewerId, isAdmin, isReviewer }));
  const inYourTurn = new Set(yourTurn.map((l) => l.id));
  const rest = (reviews ? reviewGroups() : byTurn ? turnGroups() : sorted).map((g) => ({ ...g, rows: g.rows.filter((l) => !inYourTurn.has(l.id)) })).filter((g) => g.rows.length > 0);
  const base = yourTurn.length ? [{ rank: -3, key: "yourturn", label: "Your turn", rows: yourTurn }, ...rest] : rest;
  const paidGroup = { rank: -2, key: "paid", label: "Paid call waiting", rows: owed };
  const grouped = owed.length && !reviews ? (sort === "next" && yourTurn.length ? [base[0], paidGroup, ...base.slice(1)] : [paidGroup, ...base]) : base;
  const showHeaders = reviews || byTurn || grouped.length > 1;
  const isCollapsed = (key: string) => (collapsedGroups.has(key) ? !collapsedGroups.has(`open:${key}`) || false : key === "notfit" && showHeaders && !collapsedGroups.has(`open:${key}`));
  const flipGroup = (key: string) =>
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      const closed = isCollapsed(key);
      next.delete(key);
      next.delete(`open:${key}`);
      next.add(closed ? `open:${key}` : key);
      return next;
    });

  // "Call & details": done when nothing the client needs is still open; otherwise how many things remain.
  function detailsState(l: MandateCandidateRow): { done: boolean; text: string; title: string } {
    if (l.in_shortlist) return { done: true, text: "Call & details", title: "Complete: this person is with the client" };
    const left = readiness[l.id];
    if (left === undefined) return { done: false, text: "Call & details", title: "Checking what is still needed" };
    if (left.length === 0) return { done: true, text: "Call & details", title: "Everything the client needs is filled in" };
    return { done: false, text: `Call & details · ${left.length} to do`, title: `Still needed: ${left.map(blockerWord).join(", ")}` };
  }

  const ago = (iso: string | null) => {
    if (!iso) return "";
    const d = Math.floor((now - new Date(iso).getTime()) / 86_400_000);
    return d <= 0 ? "today" : d < 14 ? `${d}d` : d < 60 ? `${Math.floor(d / 7)}w` : `${Math.floor(d / 30)}mo`;
  };
  // A call counts as logged once we remember something they said, or the details are complete.
  const callLogged = (l: MandateCandidateRow) => !!readMemory(l.candidate.segment_data) || detailsState(l).done;

  const musts = ((mandateContext.must_haves as string[] | undefined) ?? []).filter(Boolean);
  const checksFor = (l: MandateCandidateRow) => mustChecks(musts, l.candidate, l.share_review, l.cv_checks);

  // One line that says where this person stands. Colour is used only where it means something.
  function standing(l: MandateCandidateRow): { text: string; cls: string; title?: string } {
    const good = "text-emerald-700 dark:text-emerald-400";
    const warn = "text-amber-700 dark:text-amber-400";
    const bad = "text-rose-700 dark:text-rose-400";
    const plain = "text-slate-500";
    if (l.stage === "rejected") return { text: "Rejected", cls: bad };
    if (l.stage === "pulled_back") return { text: "Pulled back", cls: plain };
    if (l.stage === "placed") return { text: "Placed", cls: good };
    if (l.client_feedback === "not_interested") return { text: "Client passed", cls: bad };
    if (l.client_offer_intent_at && l.stage !== "offer") return { text: "Client wants to make an offer", cls: good };
    const pay = payWarning(l.candidate.current_fixed_ctc, l.candidate.expected_fixed_ctc);
    const shared = l.client_feedback ? (l.client_feedback === "interview_requested" ? "Client wants an interview" : "Client shortlisted") : l.in_shortlist ? "With client" : null;
    if (shared) return pay ? { text: `${shared} · Check the pay figure`, cls: warn, title: pay } : { text: shared, cls: good };
    const failed = checksFor(l).filter((x) => x.status === "not_met");
    if (failed.length) return { text: failed.length === 1 ? "1 must-have not met" : `${failed.length} must-haves not met`, cls: bad, title: failed.map((x) => x.requirement).join("\n") };
    const rec = l.match_assessment?.recommendation;
    const fit = rec === "Strong Fit" ? "Strong fit" : rec === "Not a Fit" ? "Not a fit" : rec === "Fit with Reservations" ? "" : "Needs a call";
    const concerns = allConcerns(l.match_assessment, l.candidate).map((x) => x.label);
    if (pay) concerns.unshift("Check the pay figure");
    const words = [fit, ...concerns.slice(0, 1)].filter(Boolean);
    if (!words.length) words.push(rec ? "Fit with reservations" : "Needs a call");
    return {
      text: words.join(" · ") + (concerns.length > 1 ? ` +${concerns.length - 1}` : ""),
      cls: rec === "Not a Fit" ? bad : concerns.length ? warn : rec === "Strong Fit" ? good : plain,
      title: concerns.join("\n") || undefined,
    };
  }

  const factsOf = (c: MandateCandidateRow["candidate"]) =>
    [
      c.total_experience_years != null ? `${c.total_experience_years} yrs` : null,
      c.current_fixed_ctc != null || c.expected_fixed_ctc != null ? `${c.current_fixed_ctc ?? "—"} → ${c.expected_fixed_ctc ?? "—"} LPA` : null,
      tidyNotice(c.notice_period),
      tidyPlace(c.current_location),
    ]
      .filter(Boolean)
      .join(" · ");

  // How this person got into this role, in plain words: who added them and from where, or that they applied.
  function sourceLine(l: MandateCandidateRow, src: { label: string; detail: string | null }) {
    if (l.origin === "team" || l.origin === "vendor" || l.origin === "ai") {
      const profile = src.label.startsWith("Uploaded by") || src.label === "Naukri export" || src.label === "Saved from LinkedIn" ? ` · profile: ${src.label.toLowerCase().replace(/^uploaded/, "uploaded")}` : "";
      return `${l.origin_label}${profile}`;
    }
    return src.label + (src.detail ? ` (${src.detail})` : "");
  }

  function renderRow(l: MandateCandidateRow, activeRowId: string | null) {
    const c = l.candidate;
    const done = DONE.includes(l.stage);
    const where = standing(l);
    const src = leadSourceOf(c, l.origin, l.origin_label, l.uploader_name);
    const isActive = activeRowId === l.id;
    // The stage tag only helps when the list mixes stages; on a single-stage view it repeats on every row.
    const mixedStages = new Set(rows.map((r) => r.stage)).size > 1;
    const stability = c.stability_score != null ? Math.round(Number(c.stability_score)) : null;
    return (
      <li key={l.id} className={`border-b border-slate-100 last:border-b-0 dark:border-slate-800 ${claimRowTint(claimsByCandidate[c.id]?.claims, isActive) ?? (isActive ? "bg-slate-100 dark:bg-slate-800" : "hover:bg-slate-50 dark:hover:bg-slate-800/50")} ${done ? "opacity-70" : ""}`}>
        <div className="group relative flex items-start gap-2.5 px-3 py-3">
          <input type="checkbox" checked={selected.has(l.id)} onChange={() => setSelected((p) => toggle(p, l.id))} aria-label={`Select ${c.full_name}`} className={`absolute left-[1.375rem] top-[1.5rem] z-10 h-4 w-4 cursor-pointer accent-teal-600 ${selected.size ? "" : "opacity-0 focus:opacity-100 group-hover:opacity-100"}`} />
          <button
            type="button"
            onClick={() => { setActiveId(l.id); setMobileOpen(true); void markViewed(l); }}
            aria-current={isActive}
            title={`${c.full_name}: ${src.label}${src.detail ? ` · ${src.detail}` : ""}${stability != null ? ` · Stability ${stability}` : ""}`}
            className="flex min-w-0 flex-1 gap-2.5 text-left"
          >
            <span aria-hidden title={l.match_assessment?.recommendation ?? "Not read yet"} className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[13px] font-bold ring-2 transition-opacity ${selected.size ? "opacity-0" : "group-hover:opacity-0"} ${fitRing(l.match_assessment?.recommendation)}`}>{initialsOf(tidyName(c.full_name))}</span>
            <span className="min-w-0 flex-1">
            <span className="flex items-baseline justify-between gap-2">
              <span className="flex min-w-0 items-baseline gap-1.5">
                <span className="truncate text-[15px] font-semibold text-slate-900 dark:text-slate-100">{tidyName(c.full_name)}</span>
                {!l.viewed_at && ["sourced", "screened"].includes(l.stage) && <span className="h-2 w-2 shrink-0 self-center rounded-full bg-teal-600" title="Not opened yet" aria-label="Not opened yet" />}
                {(voiceByCandidate[c.id] || waVoiceByCandidate[c.id]) && <span className="shrink-0 self-center"><VoiceChip title={voiceByCandidate[c.id] ? "Added a voice note with an application" : "Sent a voice note on WhatsApp"} /></span>}
                {aiCallByCandidate[c.id] && <span className={`shrink-0 self-center rounded-full px-2 py-0.5 text-[12px] font-semibold ${AI_CALL_CHIP[aiCallByCandidate[c.id].state].cls}`} title="The AI recruiter's latest call to this person for this role">{AI_CALL_CHIP[aiCallByCandidate[c.id].state].text}</span>}
              </span>
              <span className="shrink-0 text-[12px] text-slate-400" title={l.created_at ? `Added ${new Date(l.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}` : undefined}>{l.origin === "applied" ? "Applied" : "Added"} {ago(l.created_at)}</span>
            </span>
            <span className="block truncate text-[13px] text-slate-600 dark:text-slate-300">{[c.current_job_title, c.current_employer].filter(Boolean).join(" · ") || "Current title not known"}</span>
            <span className="block truncate text-[13px] tabular-nums text-slate-500">{factsOf(c) || "No facts yet"}</span>
            <span className="mt-0.5 flex items-center justify-between gap-2">
              <span className={`min-w-0 truncate text-[13px] ${where.cls}`} title={where.title}>{where.text}</span>
              {mixedStages && <span className={`shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold ${stageLook(l.stage).soft}`}>{stageLook(l.stage).label}</span>}
            </span>
            {!reviews && l.ok_status && !l.in_shortlist && !done && (
              <span className="mt-1 flex flex-wrap items-center gap-1">
                <span className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${okCls[l.ok_status]}`}>{turnText(l, staff, viewerId ?? undefined)}</span>
              </span>
            )}
            {reviews && lastNote(l) && <span className="mt-0.5 line-clamp-2 text-[13px] text-slate-700 dark:text-slate-300">{lastNote(l)}</span>}
            <ClaimChip info={claimsByCandidate[c.id]} mandateId={mandateId} quiet />
            {owedCall(l) && <span className="mt-1 block"><PaidCallBadge call={paidByCandidate[c.id]} /></span>}
            </span>
          </button>
        </div>
      </li>
    );
  }
  // The database enforces this; saying it here first is kinder than an error after the press.
  const okLocked = (l: MandateCandidateRow) => !isAdmin && l.ok_status !== "ok" && (l.ok_status ? !(isReviewer && l.ok_reviewer === viewerId) : needsOk && !isReviewer);
  // The person's own reviewer once asked; before that, the role's.
  const reviewerName = (id: string | null | undefined) => (reviewers.find((r) => r.id === id) ?? reviewers.find((r) => r.id === roleReviewer) ?? reviewers[0])?.name ?? "your admin";
  const canActRow = (l: MandateCandidateRow) => !["rejected", "pulled_back", "placed"].includes(l.stage);

  function verdictOf(l: MandateCandidateRow) {
    const a = l.match_assessment;
    if (!a) return null;
    const rec = recOf(l);
    const decided = ["placed", "offer"].includes(l.stage) || l.client_feedback === "interested";
    const unknown = musts.length > 0 ? checksFor(l).filter((x) => x.status === "ask").length : 0;
    const title = decided
      ? `${l.stage === "placed" ? "Placed" : l.stage === "offer" ? "Offer made" : "Client shortlisted"} (early read: ${rec})`
      : rec === "Needs a call" ? "Can't tell yet: needs a call" : rec === "Strong Fit" ? (unknown ? `Strong fit on paper · ${unknown} must-have${unknown === 1 ? "" : "s"} to confirm` : "Strong fit") : rec === "Not a Fit" ? "Not a fit" : rec === "Fit with Reservations" ? "Fit with reservations" : null;
    if (!title) return null;
    const tone = decided || rec === "Strong Fit" ? ("good" as const) : rec === "Not a Fit" ? ("bad" as const) : ("plain" as const);
    return { title, tone, alert: payWarning(l.candidate.current_fixed_ctc, l.candidate.expected_fixed_ctc), checks: [...a.red_flags.map(plainGap), ...profileConcerns(l.candidate).map((x) => x.detail), ...a.missing.map(plainGap)].slice(0, 6), good: a.positives.slice(0, 4) };
  }

  function renderPane(l: MandateCandidateRow) {
    const c = l.candidate;
    const rec = recOf(l);
    const answers = applicationAnswersByCandidate[c.id];
    const resumeUrl = resumeSignedUrlByCandidate[c.id];
    const canAct = canActRow(l);
    const edu = l.education.filter((e) => e.degree || e.institution).slice(0, 2);
    const src = leadSourceOf(c, l.origin, l.origin_label, l.uploader_name);
    const memory = readMemory(c.segment_data);
    const ds = detailsState(l);
    const logged = callLogged(l);
    const a = l.match_assessment;
    const fact = (label: string, value: string | null | undefined) => <FactTile label={label} value={value} />;
    // What they told us on other roles' application questions, saved on the profile for every later role.
    const savedAnswers = ((c.segment_data as { application_answers?: Record<string, { q?: string; a?: unknown; mandate_id?: string; at?: string }> } | null)?.application_answers) ?? {};
    const earlierAnswers = Object.values(savedAnswers).filter((x) => x?.q && x.mandate_id !== mandateId && x.a != null && x.a !== "");
    const voice = voiceByCandidate[c.id];
    const tabs: { key: "overview" | "details" | "share" | "answers"; label: string; dot?: boolean }[] = [
      { key: "overview", label: "Overview" },
      ...(canAct ? [{ key: "details" as const, label: "Call & details", dot: !ds.done }, { key: "share" as const, label: l.in_shortlist ? "With client" : "Share with client" }] : []),
      ...((answers && answers.length > 0) || earlierAnswers.length > 0 ? [{ key: "answers" as const, label: `Answers (${(answers?.length ?? 0) + earlierAnswers.length})` }] : []),
    ];
    const curTab = tabs.some((t) => t.key === tab) ? tab : "overview";
    const left = readiness[l.id];
    const shownName = tidyName(c.full_name);
    const contacts = ((mandateContext.clientContacts as { full_name: string; email: string | null; is_primary: boolean }[] | undefined) ?? []).filter((x) => x.email);
    const contact = contacts.find((x) => x.is_primary) ?? contacts[0];
    // Opens a draft in the recruiter's own mail app. The CRM sends nothing.
    const followUp = contact
      ? `mailto:${contact.email}?subject=${encodeURIComponent(`Feedback on ${shownName} for ${mandateContext.role_title as string}`)}&body=${encodeURIComponent(`Hi ${tidyName(contact.full_name).split(" ")[0]},\n\nChecking in on ${shownName}, whom we shared for the ${mandateContext.role_title as string} role. Do you have any feedback, or shall we set up a conversation?\n\nThanks`)}`
      : null;
    const toConfirm = blockerSummary(left ?? []);
    const payNote = payWarning(c.current_fixed_ctc, c.expected_fixed_ctc);
    return (
      <ContactGuard candidateId={c.id} mandateId={mandateId} name={c.full_name} claims={claimsByCandidate[c.id]?.claims}>
      <div data-pane className="flex min-h-0 flex-col">
        <div className="sticky top-0 z-10 bg-white dark:bg-slate-900">
        <div className="flex flex-wrap items-start gap-4 border-b border-slate-100 p-5 dark:border-slate-800">
          <button type="button" onClick={() => setMobileOpen(false)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[13px] lg:hidden"><ArrowLeft className="h-3.5 w-3.5" /> List</button>
          <div className="min-w-[180px] flex-1">
            <Link href={`/candidates/${c.id}`} target="_blank" rel="noopener noreferrer" onClick={() => void markViewed(l)} className="text-[20px] font-semibold leading-tight tracking-tight text-slate-900 hover:underline dark:text-slate-100">{shownName}</Link>
            <p className="truncate text-[13px] text-slate-500">{[c.current_job_title, c.current_employer].filter(Boolean).join(" at ") || "Current title not known"}</p>
            <p className="mt-0.5 text-[13px] tabular-nums text-slate-500">{factsOf(c)}</p>
            <CareerStrip profile={c.career_timeline_profile} resume={c.career_timeline_resume} />
            {c.stability_score != null && <span className={`mt-1.5 inline-block rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${stabilityRead(Math.round(Number(c.stability_score))).cls}`} title="How long they tend to stay in a job, out of 100">Stability {Math.round(Number(c.stability_score))} · {stabilityRead(Math.round(Number(c.stability_score))).word}</span>}
            {voice ? (
              <button
                type="button"
                onClick={(e) => {
                  const audio = e.currentTarget.closest("[data-pane]")?.querySelector<HTMLAudioElement>("audio[data-voice]");
                  if (!audio) return;
                  audio.scrollIntoView({ behavior: "smooth", block: "center" });
                  void audio.play().catch(() => {});
                }}
                className={`${voiceChipClass} mt-2 px-3 py-1.5 text-[13px] hover:bg-teal-700`}
              >
                <Mic className="h-3.5 w-3.5" /> Play voice note{voice.seconds ? ` · ${voice.seconds}s` : ""}
              </button>
            ) : waVoiceByCandidate[c.id] ? (
              <Link href={`/candidates/${c.id}`} target="_blank" rel="noopener noreferrer" className={`${voiceChipClass} mt-2 px-3 py-1.5 text-[13px] hover:bg-teal-700`}>
                <Mic className="h-3.5 w-3.5" /> Voice note on the profile
              </Link>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {resumeUrl ? (
              <span className="inline-flex [&>button]:h-8 [&>button]:rounded-lg [&>button]:border [&>button]:border-teal-600 [&>button]:bg-white [&>button]:px-3 [&>button]:text-[13px] dark:[&>button]:bg-slate-900">
                <ResumePreview signedUrl={resumeUrl} fileName={(c.resume_file_url ?? `${c.full_name}-resume`).replace(/^resumes\//, "")} label="Preview CV" candidateId={c.id} onOpen={() => void markViewed(l)} />
              </span>
            ) : <span className="text-[13px] text-slate-400">No CV</span>}
            {canAct && (
              <PipelineWhatsApp candidateId={c.id} candidateName={c.full_name} phone={c.phone} missing={c.readiness_missing} stage={l.stage} roleTitle={mandateContext.role_title ?? null} cities={(mandateContext.cities as string[] | undefined) ?? null} workMode={(mandateContext.work_mode as string | null | undefined) ?? null} />
            )}
              <RowMenu label={`More actions for ${c.full_name}`}>
                {canAct && !l.in_shortlist && <MenuItem onClick={async () => { try { await markSharedOffline(supabase, l.id); setMessage({ type: "success", text: `Recorded: you shared ${c.full_name}'s profile with the client yourself. You can now move their stage. They stay out of the client's portal.` }); } catch (e) { setMessage({ type: "error", text: errorText(e, "Couldn't save that.") }); } }}>I shared them myself (outside the portal)</MenuItem>}
                {l.in_shortlist && CAN_PULL_BACK.includes(l.stage) && <MenuItem onClick={() => setPullRow(l)} danger>Pull back from the client</MenuItem>}
                {resumeUrl && <MenuItem href={resumeUrl} download onClick={() => void markViewed(l)}>Download CV</MenuItem>}
                <MenuItem href={`/candidates/${c.id}`}>Full profile and timeline</MenuItem>
                <p className="mt-1 border-t border-slate-100 px-3 pb-1 pt-2 text-[12px] font-semibold uppercase tracking-wide text-slate-400 dark:border-slate-800">Move to stage</p>
                <div className="max-h-52 overflow-y-auto">
                  {STAGES.filter((x) => x !== l.stage).map((x) => <MenuItem key={x} onClick={() => { if (!busy) void pickStage(l, x); }}>{stageLook(x).label}</MenuItem>)}
                </div>
              </RowMenu>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 border-b border-slate-100 px-5 dark:border-slate-800">
        <div role="tablist" className="flex gap-6 overflow-x-auto">
          {tabs.map((t) => (
            <button key={t.key} role="tab" type="button" aria-selected={curTab === t.key} onClick={() => setTab(t.key)} className={`-mb-px inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 py-2.5 text-[14px] font-medium ${curTab === t.key ? "border-teal-600 text-slate-900 dark:text-slate-100" : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"}`}>
              {t.label}{t.dot && <span className="inline-block h-1.5 w-1.5 rounded-full bg-amber-400" />}
            </button>
          ))}
        </div>
        {(() => {
          // Where they are in the process, as seven small dots and the name of the current step, on the tab row.
          const at = JOURNEY.indexOf(l.stage === "client_shortlisted" ? "client_interview" : DONE.includes(l.stage) ? (l.rejected_from_stage ?? "sourced") : l.stage);
          const closed = DONE.includes(l.stage);
          return (
            <p className="flex shrink-0 items-center gap-2 text-[13px] font-medium text-slate-700 dark:text-slate-200" aria-label={`Stage: ${stageLook(l.stage).label}`} title={JOURNEY.map((x) => stageLook(x).label).join(" → ")}>
              <span className="flex gap-1" aria-hidden>
                {JOURNEY.map((step, i) => (
                  <span key={step} className={`h-1.5 w-3 rounded-full ${i > at ? "bg-slate-200 dark:bg-slate-700" : closed ? "bg-rose-400" : stageLook(l.stage).dot}`} />
                ))}
              </span>
              {stageLook(l.stage).label}
            </p>
          );
        })()}
        </div>

        </div>
        <div className="min-h-0 flex-1 space-y-4 p-5">
          {canAct && l.client_offer_intent_at && l.stage !== "offer" && (
            <OfferIntentBanner
              name={shownName}
              busy={busy}
              onConfirm={async () => {
                if (!(await move(l, "offer", "client_portal"))) return;
                await supabase.from("candidate_mandate_links").update({ client_offer_intent_at: null }).eq("id", l.id);
                setRows((prev) => prev.map((r) => (r.id === l.id ? { ...r, client_offer_intent_at: null } : r)));
              }}
              onClear={async () => {
                const { error } = await supabase.from("candidate_mandate_links").update({ client_offer_intent_at: null }).eq("id", l.id);
                if (error) return setMessage({ type: "error", text: error.message });
                setRows((prev) => prev.map((r) => (r.id === l.id ? { ...r, client_offer_intent_at: null } : r)));
              }}
            />
          )}
          {canAct && (
            <NextStep
              key={l.id}
              linkId={l.id}
              candidateId={c.id}
              mandateId={mandateId}
              name={shownName}
              phone={c.phone ?? null}
              stage={l.stage}
              inShortlist={l.in_shortlist || (STAGE_ORDER[l.stage] ?? 0) >= STAGE_ORDER["submitted"]}
              logged={logged}
              detailsDone={ds.done}
              itemsLeft={left?.length ?? 0}
              toConfirm={toConfirm ?? ""}
              clientFeedback={l.client_feedback ?? null}
              followUp={followUp}
              paid={paidByCandidate[c.id]}
              claim={claimsByCandidate[c.id]}
              isAdmin={isAdmin}
              busy={busy}
              status={l.ok_status ?? null}
              thread={l.ok_thread ?? []}
              reviewerId={l.ok_reviewer}
              askedById={l.ok_asked_by}
              names={staff}
              roleNeedsOk={needsOk}
              isReviewer={isReviewer}
              canDecide={isAdmin || (isReviewer && (!l.ok_status || l.ok_reviewer === viewerId))}
              choices={reviewers.filter((r) => r.id !== viewerId)}
              recruiters={recruiters.filter((r) => r.id !== viewerId)}
              defaultChoice={roleReviewer}
              onShortlist={() => void move(l, "shortlisted")}
              onDetails={() => { setTab("details"); void markViewed(l); }}
              onShare={() => {
                if (l.in_shortlist) return setTab("share");
                if (okLocked(l)) return setMessage({ type: "error", text: `${tidyName(c.full_name)} needs ${reviewerName(l.ok_reviewer)}'s OK before sharing.` });
                if (logged && ds.done) return void shortlist(l);
                setTab("details");
                setMessage({ type: "error", text: `Complete the call and details first, then share ${tidyName(c.full_name)}.${toConfirm ? ` Still needed: ${toConfirm}.` : ""}` });
              }}
              onReject={() => setRejectRow(l)}
              onDeclined={() => void move(l, "rejected", "recruiter", { rejectionCategory: "candidate_declined_after_call" })}
              onDecided={(said) => openNext(l.id, said)}
              verdict={verdictOf(l)}
              onChange={(next) => setRows((prev) => prev.map((r) => (r.id === l.id ? { ...r, ...next } : r)))}
            />
          )}
          {!canAct && claimsByCandidate[c.id]?.claims.length ? <p className="text-[13px] text-slate-500"><ClaimChip info={claimsByCandidate[c.id]} mandateId={mandateId} /></p> : null}
          {aiCallByCandidate[c.id] && <AiCallCard info={aiCallByCandidate[c.id]} />}
          <KeyFacts l={l} voice={voice} wa={waVoiceByCandidate[c.id]} />
          {!canAct && !!l.ok_thread?.length && (
            <div className="space-y-2">
              <p className="text-[14px] font-semibold text-slate-900 dark:text-slate-100">Review history</p>
              <ReviewHistory thread={l.ok_thread} />
            </div>
          )}
          {curTab === "overview" && (
            <div className="space-y-4">
              <p className="text-[13px] leading-6 text-slate-500">
                {[
                  logged ? `Called${memory?.at ? ` ${fmtDate(memory.at)}` : ""}` : "Not called yet",
                  sourceLine(l, src),
                  ...(moreFacts
                    ? [
                        l.match_score != null ? `Match ${Math.min(100, Math.round(l.match_score))} of 100` : null,
                        c.open_to_relocation === "Yes" ? "Will relocate" : c.open_to_relocation === "No" ? "Will not relocate" : c.open_to_relocation ? "May relocate" : null,
                        `${l.origin === "applied" ? "Applied" : "Added"} ${fmtDate(l.created_at)}`,
                        voice ? null : waVoiceByCandidate[c.id] ? "WhatsApp voice note on the profile" : null,
                      ]
                    : []),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                <button type="button" onClick={() => setMoreFacts((v) => !v)} aria-expanded={moreFacts} className="ml-2 font-medium text-teal-700 hover:underline dark:text-teal-300">{moreFacts ? "Less" : "More"}</button>
              </p>
              {payNote && !(canAct && a) && <p className="text-[14px] font-medium text-amber-700 dark:text-amber-400">{payNote} Check it on a call.</p>}

              {musts.length > 0 && canAct && !l.in_shortlist && (
                (() => {
                  // One block for the whole call: the ticks, then only what is still missing to share. "Review of N" and
                  // "a short note on N" count once per must-have, so the number matches what the person still has to do.
                  const left = readiness[l.id];
                  const remaining = (left ?? []).reduce((n, b) => n + Number(/^(?:Review of|A short note on) (\d+)/.exec(b)?.[1] ?? 1), 0);
                  return (
                    <MustTicks
                      key={l.id}
                      linkId={l.id}
                      checks={checksFor(l)}
                      review={l.share_review}
                      title="On the call"
                      summary={left === undefined ? undefined : remaining === 0 ? { text: "Ready to share", ok: true } : { text: `${remaining} left to share`, ok: false }}
                      forceOpen={remaining > 0}
                      onSaved={(next) => {
                        setRows((prev) => prev.map((r) => (r.id === l.id ? { ...r, share_review: next } : r)));
                        void refreshReadiness([l.id]);
                      }}
                    >
                      {left && (
                        <StillNeeded
                          key={l.id}
                          candidateId={c.id}
                          mandateId={mandateId}
                          blockers={left}
                          aiFilled={aiFilledOf(c.segment_data)}
                          note={callNotes[c.id] ?? ""}
                          onNote={(v) => sharedNoteFor(c.id).setNote(v)}
                          savedNote={savedNoteOf(c.id)}
                          onCallSaved={(n) => sharedNoteFor(c.id).onSaved(n)}
                          onOpenDetails={() => setTab("details")}
                          onSaved={async (saved) => {
                            setRows((prev) => prev.map((r) => (r.candidate.id === c.id ? { ...r, candidate: { ...r.candidate, ...(saved as Partial<MandateCandidateRow["candidate"]>) } } : r)));
                            await refreshReadiness([l.id]);
                            router.refresh();
                          }}
                        />
                      )}
                    </MustTicks>
                  );
                })()
              )}
              {musts.length > 0 && !(canAct && !l.in_shortlist) && (() => {
                const checks = checksFor(l);
                const count = (s: MustStatus) => checks.filter((x) => x.status === s).length;
                const allMet = checks.length > 0 && count("met") === checks.length;
                return (
                  <details key={l.id} open={!allMet} className="border-t border-slate-100 pt-4 dark:border-slate-800">
                    <summary className="flex cursor-pointer list-none flex-wrap items-baseline justify-between gap-2 [&::-webkit-details-marker]:hidden">
                      <span className="text-[14px] font-semibold text-slate-900 dark:text-slate-100">{allMet ? `All ${checks.length} must-haves met` : "Must-haves"}</span>
                      <span className="text-[13px] text-slate-500">{allMet ? "Show" : (["met", "partial", "not_met", "ask"] as const).filter((s) => count(s) > 0).map((s) => `${count(s)} ${s === "ask" ? "to ask on the call" : MUST_MARK[s].word.toLowerCase()}`).join(" · ")}</span>
                    </summary>
                    <ul className="mt-2.5 space-y-2">
                      {checks.map((x) => (
                        <li key={x.requirement} className="flex items-start gap-2.5">
                          <span title={MUST_MARK[x.status].word} aria-label={MUST_MARK[x.status].word} className={`mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[12px] font-bold ${MUST_MARK[x.status].cls}`}>{MUST_MARK[x.status].mark}</span>
                          <span className="min-w-0 text-[14px]"><span className="text-slate-800 dark:text-slate-200">{x.requirement}</span> {x.status !== "ask" && <span className="text-[13px] text-slate-400">{x.note}</span>}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                );
              })()}

              {!canAct && (
              <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                {(() => {
                  const decided = ["placed", "offer"].includes(l.stage) || l.client_feedback === "interested";
                  const unknownMusts = musts.length > 0 ? checksFor(l).filter((x) => x.status === "ask").length : 0;
                  const title = !a ? "Why this fit" : decided ? (l.stage === "placed" ? "Placed" : l.stage === "offer" ? "Offer made" : "Client shortlisted") : rec === "Needs a call" ? "Can't tell yet: needs a call" : rec === "Strong Fit" ? (unknownMusts ? `Strong fit on paper · ${unknownMusts} must-have${unknownMusts === 1 ? "" : "s"} to confirm` : "Strong fit") : rec === "Not a Fit" ? "Not a fit" : rec === "Fit with Reservations" ? "Fit with reservations" : "Why this fit";
                  const tone = decided || rec === "Strong Fit" ? "text-emerald-700 dark:text-emerald-400" : rec === "Not a Fit" ? "text-rose-700 dark:text-rose-400" : "text-slate-900 dark:text-slate-100";
                  return (
                    <p className={`mb-2 text-[14px] font-semibold ${a ? tone : "text-slate-900 dark:text-slate-100"}`}>
                      {title}
                      {a && decided && <span className="ml-2 text-[13px] font-normal text-slate-400">Our early read said: {rec}</span>}
                    </p>
                  );
                })()}
                {a ? (
                  <div className="space-y-3 text-[14px]">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <p className="text-[12px] font-medium uppercase tracking-wide text-emerald-700 dark:text-emerald-400">Going for them</p>
                        {a.positives.length === 0 && <p className="text-slate-400">Nothing yet.</p>}
                        {a.positives.slice(0, 5).map((x) => (<p key={x} className="flex gap-1.5 text-slate-700 dark:text-slate-300"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" /> {x}</p>))}
                      </div>
                      <div className="space-y-1.5">
                        <p className="text-[12px] font-medium uppercase tracking-wide text-amber-700 dark:text-amber-400">To check</p>
                        {a.red_flags.length + a.missing.length + profileConcerns(c).length === 0 && <p className="text-slate-400">Nothing to flag.</p>}
                        {[...a.red_flags.map(plainGap), ...profileConcerns(c).map((x) => x.detail), ...a.missing.map(plainGap)].slice(0, 8).map((x) => (<p key={x} className="flex gap-1.5 text-slate-700 dark:text-slate-300"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" /> {x}</p>))}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-[14px] text-slate-400">Not read yet.</p>
                )}
              </div>
              )}

              <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                <p className="mb-1.5 text-[14px] font-semibold text-slate-900 dark:text-slate-100">What we remember from calls</p>
                {memory ? (
                  <div className="space-y-1.5 text-[14px]">
                    {memory.summary && <p className="text-slate-700 dark:text-slate-300"><span className="font-medium">Spoke {memory.at ? fmtDate(memory.at) : "earlier"}:</span> {memory.summary}</p>}
                    <div className="flex flex-wrap gap-1.5">
                      {memory.wants.map((w) => (<span key={w} className="rounded-full bg-emerald-50 px-2 py-0.5 text-[13px] text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">Wants: {w}</span>))}
                      {memory.dealbreakers.map((w) => (<span key={w} className="rounded-full bg-rose-50 px-2 py-0.5 text-[13px] text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">Will not accept: {w}</span>))}
                    </div>
                  </div>
                ) : (
                  <p className="flex items-center gap-1.5 text-[14px] text-slate-400"><MessageCircle className="h-3.5 w-3.5" /> Nothing yet. After a call, what they said shows here and feeds matching.</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                {l.call_paid_at && <span className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-800" title="Paid ₹199 for a recruiter call">Paid call{l.call_due_at ? ` · due ${fmtDate(l.call_due_at)}` : ""}</span>}
              </div>

              <details className="group rounded-xl bg-slate-50/70 px-4 py-3 dark:bg-slate-800/40">
                <summary className="cursor-pointer list-none text-[14px] font-medium text-slate-700 dark:text-slate-200 [&::-webkit-details-marker]:hidden">Career, education and skills <span className="font-normal text-slate-500 group-open:hidden">Show</span></summary>
                <div className="mt-3 space-y-4">
              <div className="grid gap-4 text-[14px] sm:grid-cols-2">
                <div className="min-w-0 space-y-2">
                  <p className="text-[12px] font-medium uppercase tracking-wide text-slate-400">Last jobs</p>
                  {l.last_roles.length === 0 ? <p className="text-slate-400">Job history not read yet.</p> : l.last_roles.map((r, i) => (
                    <div key={i}><p className="truncate font-semibold text-slate-900 dark:text-slate-100">{r.company || "Company not given"}</p><p className="truncate text-slate-500">{r.title}</p><p className="text-slate-400">{r.period}</p></div>
                  ))}
                </div>
                <div className="min-w-0 space-y-2">
                  <p className="text-[12px] font-medium uppercase tracking-wide text-slate-400">Education</p>
                  {edu.length === 0 ? <p className="text-slate-400">Education not read yet.</p> : edu.map((e, i) => (
                    <div key={i} className="flex gap-1.5"><GraduationCap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" /><div className="min-w-0"><p className="truncate font-semibold text-slate-900 dark:text-slate-100">{e.institution || e.degree}</p><p className="truncate text-slate-500">{e.institution ? e.degree : ""}</p>{e.year && <p className="text-slate-400">{e.year}</p>}</div></div>
                  ))}
                  {c.sub_domain && <p className="text-[13px] text-slate-500">{c.sub_domain}</p>}
                </div>
              </div>
              <SkillsStrip candidateId={c.id} roleText={roleText} />
                </div>
              </details>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg bg-slate-50 px-3 py-2 text-[14px] dark:bg-slate-800/60">
                {c.phone ? <a href={`tel:${c.phone}`} className="inline-flex items-center gap-1.5 font-medium text-teal-700"><Phone className="h-3.5 w-3.5" /> {c.phone}</a> : <span className="text-slate-400">No phone</span>}
                {c.email ? <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1.5 font-medium text-teal-700"><Mail className="h-3.5 w-3.5" /> {c.email}</a> : <span className="text-slate-400">No email</span>}
              </div>
            </div>
          )}

          {curTab === "details" && canAct && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[14px] dark:bg-slate-800/60">
                <span className="text-slate-600 dark:text-slate-300">Fill this in whenever you speak to them, before or after sharing. The client sees the profile only when it is complete.</span>
                {c.phone ? <a href={`tel:${c.phone}`} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 font-semibold text-white"><Phone className="h-3.5 w-3.5" /> {c.phone}</a> : <span className="text-slate-400">No phone</span>}
              </div>
              <ConfirmDetailsPanel
                key={l.id}
                roleCluster={(mandateContext.role_cluster as string | null | undefined) ?? null}
                mandateContext={mandateContext}
                linkId={l.id}
                mandateId={mandateId}
                candidateId={c.id}
                blockers={readiness[l.id] ?? []}
                onRecheck={async () => { await refreshReadiness([l.id]); router.refresh(); }}
                sharedNote={sharedNoteFor(c.id)}
              />
            </div>
          )}

          {curTab === "share" && canAct && (
            <div className="space-y-4">
              {l.in_shortlist ? (
                <>
                {l.client_feedback && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-[14px] text-emerald-900">
                  <p className="font-semibold">With the client</p>
                  <p className="mt-0.5">{l.client_feedback ? `Their feedback: ${l.client_feedback.replace(/_/g, " ")}${l.client_note ? `. "${l.client_note}"` : ""}` : "No feedback yet. Follow up if it has been a few days."}</p>
                </div>
                )}
                <ClientWhatsApp key={l.id} link={l} role={mandateContext.role_title as string} me={(staff[viewerId ?? ""] ?? "").split(" ")[0]} />
                </>
              ) : (
                <>
                  <div className="rounded-2xl bg-slate-50/70 p-4 dark:bg-slate-800/40">
                    <p className="mb-2 text-[12px] font-medium uppercase tracking-wide text-slate-500">Before the client sees this person</p>
                    {left === undefined ? <p className="text-[14px] text-slate-400">Checking…</p> : left.length === 0 ? (
                      <p className="flex items-center gap-2 text-[14px] font-medium text-emerald-700"><Check className="h-4 w-4" /> Everything the client needs is filled in.</p>
                    ) : (
                      <ul className="space-y-1.5 text-[14px]">
                        {left.map((x) => (<li key={x} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />{blockerWord(x).replace(/^./, (ch) => ch.toUpperCase())}</li>))}
                      </ul>
                    )}
                  </div>
                  <div className="rounded-2xl bg-slate-50/70 p-4 dark:bg-slate-800/40">
                    <p className="mb-2 text-[12px] font-medium uppercase tracking-wide text-slate-500">What the client will see</p>
                    <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      {fact("Role now", [c.current_job_title, c.current_employer].filter(Boolean).join(" at ") || null)}
                      {fact("Experience", c.total_experience_years != null ? `${c.total_experience_years} yrs` : null)}
                      {fact("Location", c.current_location || null)}
                      {fact("Current", c.current_fixed_ctc != null ? `${c.current_fixed_ctc} LPA` : null)}
                      {fact("Expected", c.expected_fixed_ctc != null ? `${c.expected_fixed_ctc} LPA` : null)}
                      {fact("Notice", c.notice_period)}
                    </dl>
                    <p className="mt-2 text-[13px] text-slate-400">Plus your review of each must-have for this role.</p>
                    {payNote && <p className="mt-2 text-[13px] font-medium text-amber-700 dark:text-amber-400">{payNote} Check it before the client sees it.</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" disabled={!ds.done || !logged} onClick={() => void shortlist(l)} className="inline-flex h-9 items-center rounded-lg bg-teal-600 px-4 text-[14px] font-semibold text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50">Share with client</button>
                    {(!ds.done || !logged) && <button type="button" onClick={() => setTab("details")} className="text-[14px] font-medium text-teal-700 hover:underline">Finish the call and details first</button>}
                  </div>
                </>
              )}
            </div>
          )}

          {curTab === "answers" && (
            <div className="space-y-5">
              {(answers?.length ?? 0) > 0 && <p className="text-[12px] font-medium uppercase tracking-wide text-slate-500">This role&apos;s questions</p>}
            <ul className="space-y-3 text-[14px]">
              {(answers ?? []).map((x, i) => (<li key={i}><p className="font-medium text-slate-800 dark:text-slate-100">{x.question_text}</p><p className="text-slate-600 dark:text-slate-300">{x.answer_text ?? (x.answer_number != null ? String(x.answer_number) : x.answer_bool != null ? (x.answer_bool ? "Yes" : "No") : "—")}</p></li>))}
            </ul>
              {earlierAnswers.length > 0 && (
                <div>
                  <p className="mb-2 text-[12px] font-medium uppercase tracking-wide text-slate-500">Saved from earlier applications</p>
                  <ul className="space-y-3 text-[14px]">
                    {earlierAnswers.map((x, i) => (<li key={i}><p className="font-medium text-slate-800 dark:text-slate-100">{x.q}</p><p className="text-slate-600 dark:text-slate-300">{typeof x.a === "boolean" ? (x.a ? "Yes" : "No") : String(x.a)}</p></li>))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      </ContactGuard>
    );
  }

  const visible = grouped.filter((g) => !isCollapsed(g.key)).flatMap((g) => g.rows);
  const activeRow = rows.find((r) => r.id === activeId) ?? visible[0] ?? null;

  // After a decision, move on to the next person in the list as it is shown now.
  const nextAfter = (id: string) => {
    const i = visible.findIndex((r) => r.id === id);
    return (i < 0 ? null : (visible[i + 1] ?? visible[i - 1]))?.id ?? null;
  };
  const openNext = (id: string, said: string) => {
    const next = nextAfter(id);
    if (next) setActiveId(next);
    setMessage({ type: "success", text: next ? `${said} Showing the next person.` : said });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      if (t?.isContentEditable || e.metaKey || e.ctrlKey || e.altKey) return;
      const i = visible.findIndex((r) => r.id === activeRow?.id);
      if ((e.key === "j" || e.key === "ArrowDown") && visible[i + 1]) { e.preventDefault(); setActiveId(visible[i + 1].id); }
      if ((e.key === "k" || e.key === "ArrowUp") && i > 0) { e.preventDefault(); setActiveId(visible[i - 1].id); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  // The small "who to select" menu next to the select-all box closes on an outside click or Escape.
  const [selMenu, setSelMenu] = useState(false);
  const selMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!selMenu) return;
    const close = (e: MouseEvent) => { if (!selMenuRef.current?.contains(e.target as Node)) setSelMenu(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setSelMenu(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [selMenu]);

  function toggleWide() {
    const next = !wide;
    setWide(next);
    window.dispatchEvent(new CustomEvent("mandate-panel-collapse", { detail: { collapsed: next } }));
  }

  if (rows.length === 0) return <div>{(toolbar || tools) && <div className="mb-2 space-y-2">{toolbar && <div className="flex items-center justify-end gap-1">{toolbar}</div>}{tools}</div>}<p className="rounded-ros-xl border border-dashed border-slate-300 px-4 py-10 text-center text-sm text-slate-500">No candidates in this stage.</p></div>;

  return (
    <div>
      {message && (
        <p className={`mb-3 rounded-lg px-3 py-2 text-[14px] ${message.type === "error" ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`} role="status">
          {message.text}
        </p>
      )}
      <div className={selected.size > 0 ? "mb-3" : ""}>
        <MandateBulkActionsBar
          rows={rows}
          setRows={setRows}
          selected={selected}
          setSelected={setSelected}
          setMessage={setMessage}
          mandateContext={mandateContext as { mandateId: string; role_title: string; client_name: string; [key: string]: unknown }}
        />
      </div>
      <div className="grid items-start gap-3 lg:grid-cols-[minmax(350px,430px)_minmax(0,1fr)]">
        <div className={`${mobileOpen ? "hidden lg:block" : ""} overflow-hidden rounded-ros-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:max-h-[calc(100vh-190px)] lg:overflow-y-auto`}>
          <div className="sticky top-0 z-[2] flex items-center gap-2.5 border-b border-slate-100 bg-white py-2 pl-3 pr-2 dark:border-slate-800 dark:bg-slate-900">
            <div ref={selMenuRef} className="relative flex shrink-0 items-center">
              <input type="checkbox" checked={selected.size === rows.length} onChange={() => setSelected(selected.size === rows.length ? new Set() : new Set(rows.map((r) => r.id)))} aria-label={`Select all ${rows.length}`} title={`Select all ${rows.length}`} className="h-3.5 w-3.5 shrink-0 accent-teal-600" />
              {rows.some((r) => r.origin !== "applied") && rows.some((r) => r.origin === "applied") && (
                <>
                  <button type="button" aria-haspopup="menu" aria-expanded={selMenu} aria-label="Choose who to select" onClick={() => setSelMenu((v) => !v)} className="ml-0.5 inline-flex h-6 w-5 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800">
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                  </button>
                  {selMenu && (
                    <div role="menu" className="absolute left-0 top-full z-30 mt-1.5 w-52 rounded-xl border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                      {[
                        { label: `Everyone (${rows.length})`, pick: rows },
                        { label: `Applicants (${rows.filter((r) => r.origin === "applied").length})`, pick: rows.filter((r) => r.origin === "applied") },
                        { label: `Uploaded or sourced (${rows.filter((r) => r.origin !== "applied").length})`, pick: rows.filter((r) => r.origin !== "applied") },
                      ].map((o) => (
                        <button key={o.label} type="button" role="menuitem" onClick={() => { setSelected(new Set(o.pick.map((r) => r.id))); setSelMenu(false); }} className="block w-full rounded-lg px-3 py-1.5 text-left text-[14px] text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800">{o.label}</button>
                      ))}
                      {selected.size > 0 && <button type="button" role="menuitem" onClick={() => { setSelected(new Set()); setSelMenu(false); }} className="block w-full rounded-lg px-3 py-1.5 text-left text-[14px] text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800">Clear selection</button>}
                    </div>
                  )}
                </>
              )}
            </div>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, company, city" aria-label="Search this list" title="J / K or the arrow keys move through the list" className="h-8 min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 text-[14px] outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-800" />
            {toolbar}
            <button type="button" onClick={toggleWide} aria-label={wide ? "Show role details" : "More room"} title={wide ? "Show role details" : "Hide the role details column to get more room"} className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 lg:inline-flex">
              {wide ? <PanelRightOpen className="h-4 w-4" /> : <PanelRightClose className="h-4 w-4" />}
            </button>
          </div>
          {tools && <div className="border-b border-slate-100 px-3 py-2 dark:border-slate-800">{tools}</div>}
          {grouped.length === 0 && <p className="p-6 text-center text-[14px] text-slate-400">No one matches that search.</p>}
          {grouped.map((g) => {
            const closed = isCollapsed(g.key);
            return (
              <section key={g.key}>
                {showHeaders && (
                  <button type="button" onClick={() => flipGroup(g.key)} aria-expanded={!closed} className="sticky top-[49px] z-[1] flex w-full items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2 text-left text-[12px] font-medium uppercase tracking-wide text-slate-600 dark:border-slate-800 dark:bg-slate-900">
                    <span className="inline-flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${["strong", "strongnew"].includes(g.key) ? "bg-emerald-500" : ["reservations", "chase"].includes(g.key) ? "bg-amber-500" : ["notfit", "callback"].includes(g.key) ? "bg-rose-400" : g.key === "yourturn" ? "bg-amber-400" : "bg-slate-300"}`} />{g.label}</span>
                    <span className="inline-flex items-center gap-1 tabular-nums">{g.rows.length} {closed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}</span>
                  </button>
                )}
                {!closed && <ul>{g.rows.map((l) => renderRow(l, activeRow?.id ?? null))}</ul>}
              </section>
            );
          })}
        </div>

        <div className={`${mobileOpen ? "" : "hidden lg:block"} rounded-ros-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:sticky lg:top-3 lg:max-h-[calc(100vh-190px)] lg:overflow-y-auto`}>
          {activeRow ? renderPane(activeRow) : <p className="p-10 text-center text-sm text-slate-400">Pick someone from the list.</p>}
        </div>
      </div>

      {dojRow && (
        <PlacedDateModal
          candidateName={dojRow.candidate.full_name}
          busy={busy}
          onCancel={() => setDojRow(null)}
          onConfirm={async (date) => {
            const row = dojRow;
            await move(row, "placed", "recruiter", { dateOfJoining: date });
            setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, date_of_joining: date } : r)));
            setDojRow(null);
          }}
        />
      )}

      {dropRow && (
        <DropDialog
          linkId={dropRow.id}
          candidateName={dropRow.candidate.full_name}
          clientName={(mandateContext.client_name as string) || "the client"}
          joined={dropRow.date_of_joining}
          onCancel={() => setDropRow(null)}
          onStageOnly={() => {
            const row = dropRow;
            setDropRow(null);
            void move(row, "pulled_back");
          }}
          onDone={() => {
            const row = dropRow;
            setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, stage: "pulled_back" } : r)));
            setMessage({ type: "success", text: `${row.candidate.full_name} is recorded as dropped. Billing is cancelled. See Placements for the list.` });
            setDropRow(null);
            router.refresh();
          }}
        />
      )}

      {pullRow && (
        <PullBackDialog
          candidateName={pullRow.candidate.full_name}
          clientName={(mandateContext.client_name as string) || "the client"}
          clientReacted={!!pullRow.client_feedback || ["client_interview", "client_shortlisted"].includes(pullRow.stage)}
          onCancel={() => setPullRow(null)}
          onConfirm={async () => {
            const row = pullRow;
            await pullBackFromClient(supabase, { linkId: row.id, candidateId: row.candidate.id, mandateId, candidateName: row.candidate.full_name, mandateLabel: label, stage: row.stage, existingDateOfJoining: row.date_of_joining ?? null });
            setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, in_shortlist: false, stage: "pulled_back" } : r)));
            setMessage({ type: "success", text: `${row.candidate.full_name} is no longer visible to the client. Share again from Matches whenever you want.` });
            setPullRow(null);
            router.refresh();
          }}
        />
      )}

      {rejectRow && (
        <MandateRejectModal
          candidateName={rejectRow.candidate.full_name}
          candidateId={rejectRow.candidate.id}
          mandateId={mandateId}
          submitting={busy}
          onCancel={() => setRejectRow(null)}
          onConfirm={async (result) => {
            const row = rejectRow;
            const next = nextAfter(row.id);
            await move(row, "rejected", result.source, { rejectionCategory: result.category, rejectionReason: result.note || undefined });
            if (next) setActiveId(next);
            setRejectRow(null);
          }}
        />
      )}
    </div>
  );
}

// The small "more actions" menu on a row.
function RowMenu({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen((o) => !o)} className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-300">
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open && (
        <div role="menu" onClick={() => setOpen(false)} className="absolute right-0 z-20 mt-1 w-52 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 text-[14px] shadow-lg dark:border-slate-700 dark:bg-slate-900">
          {children}
        </div>
      )}
    </div>
  );
}

function MenuItem({ children, onClick, href, download, danger }: { children: React.ReactNode; onClick?: () => void; href?: string; download?: boolean; danger?: boolean }) {
  const cls = `block w-full px-3 py-1.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800 ${danger ? "text-rose-700" : "text-slate-700 dark:text-slate-200"}`;
  if (href) {
    return (
      <a role="menuitem" href={href} download={download} target="_blank" rel="noopener noreferrer" onClick={onClick} className={cls}>
        {children}
      </a>
    );
  }
  return (
    <button type="button" role="menuitem" onClick={onClick} className={cls}>
      {children}
    </button>
  );
}
