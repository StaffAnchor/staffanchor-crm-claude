import { getViewer } from "@/lib/viewer";
import { recruitersFrom, reviewersFrom, staffNames } from "@/lib/needs-ok";
import { passPatternsFor, type PassRef } from "@/lib/client-pass-patterns";
import { lastTwoRoles } from "@/lib/last-roles";
import CopyShareLinkButton from "./copy-share-link-button";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import ShortlistLinkPanel from "./shortlist-link-panel";
import AlignCandidatesPanel from "./align-candidates-panel";
import PublicListingPanel from "./public-listing-panel";
import JobDescriptionPanel from "./job-description-panel";
import BasicDetailsPanel from "./basic-details-panel";
import GoldStandardPanel from "./gold-standard-panel";
import ScreeningQuestionsPanel from "./screening-questions-panel";
import MustHavesPanel from "./must-haves-panel";
import AiMatchesPanel from "./ai-matches-panel";
import BestMatchesPanel from "./best-matches-panel";
import { passReasonLabel } from "@/lib/pass-reasons";
import VoiceAgentTab from "./voice-agent-tab";
import AiCallFeedback from "./ai-call-feedback";
import { aiCallsByCandidate, type AiCallInfo } from "@/lib/voice/ai-call-info";
import { savedCallNotes } from "@/lib/saved-calls";
import { recordTiming } from "@/lib/page-timing";
import { type NextActionItem } from "@/components/next-action";
import RolePlaybook from "./role-playbook";
import { SmartSearchProvider, SmartSearchBar, SmartSearchTab, SmartBadge } from "./smart-search";
import { type MandateCandidateRow } from "./candidate-row";
import MandateCandidatesView from "./mandate-candidates-view";
import { tidyName } from "@/lib/display";
import SubmittedBoard from "./submitted-board";
import SubmittedClientView from "./submitted-client-view";
import DeleteMandateButton from "./delete-mandate-button";
import HeaderMenu from "./header-menu";
import UrgentToggleButton from "./urgent-toggle-button";
import PortalPreviewButton from "@/components/portal-preview-button";
import ClientPortalAccessPanel from "../../clients/[id]/client-portal-access-panel";
import ScorePipelineButton from "./score-pipeline-button";
import RoleKeyNumbers from "./role-key-numbers";
import PublishMandateButton from "./publish-mandate-button";
import ArchiveMandateButton from "./archive-mandate-button";
import UnarchiveMandateButton from "./unarchive-mandate-button";
import MandateStaffingControl from "./mandate-staffing-control";
import ShareKitButton from "./share-kit-button";
import PartnerAccessButton from "./partner-access-button";
import { hoursAgoIso } from "@/lib/hours-ago";
import QuickApplyFunnelPanel from "./quick-apply-funnel-panel";
import LinkedInSourcedPanel, { type SourcedProfile } from "./linkedin-sourced-panel";
import FeeSchedulePanel from "./fee-schedule-panel";
import ApplicationQuestionsPanel, { type ApplicationQuestion } from "./application-questions-panel";
import { Phone, Sparkles, CalendarDays, Users, ClipboardCheck, ListChecks, Share2, ClipboardList, Link2, Send } from "lucide-react";
import { StatTile } from "@/components/ui/stat-tile";
import { Badge } from "@/components/ui/badge";
import { Tabs } from "@/components/ui/tabs";
import { loadClaimInfo } from "@/lib/claims";
import { loadPaidCalls } from "@/lib/paid-calls";
import { CLIENT_LINK_COLUMNS, CLIENT_WAIT_DAYS, clientPile, isOverdue, sharedAt, type ClientLink } from "@/lib/client-status";

function daysOpen(createdAt: string) {
  const ms = Date.now() - new Date(createdAt).getTime();
  return Math.max(0, Math.floor(ms / (1000 * 60 * 60 * 24)));
}

export default async function MandateDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ back?: string; box?: string; stage?: string; person?: string }>;
}) {
  const { id } = await params;
  const { back, box, stage: initialStage, person } = await searchParams;
  const supabase = await createClient();

  // Opened from a My Desk "Mandate Tasks" item -- send "back" to that box
  // instead of the firm-wide /mandates list, matching the same fix applied
  // to the candidate detail page for profile-completion tasks (a recruiter
  // clicking through from My Desk shouldn't lose that context on the way
  // back).
  const INBOX_BOX_LABEL: Record<string, string> = {
    mandate: "Mandate Tasks",
    pipeline: "Build Pipeline",
    profiles: "Profile Completion",
  };
  const backHref = back === "inbox" ? `/inbox?box=${box && INBOX_BOX_LABEL[box] ? box : "mandate"}` : "/mandates";
  const backLabel =
    back === "inbox" ? `← My Desk — ${INBOX_BOX_LABEL[box && INBOX_BOX_LABEL[box] ? box : "mandate"]}` : "← All mandates";

  const { data: mandate } = await supabase.from("mandates").select("*").eq("id", id).single();
  if (!mandate) notFound();
  const renderStart = Date.now();

  // Everything else on the page needs only this mandate's id (or its client), so it all starts together instead of one
  // query after another. A query builder only sends when awaited, so each is wrapped to start now and awaited below.
  const q = {
    viewer: getViewer(supabase),
    links: Promise.resolve(
      supabase
        .from("candidate_mandate_links")
        .select(
          "id, added_by, match_source, stage, in_shortlist, stage_source, stage_updated_at, client_decision_at, shortlisted_at, rejected_from_stage, rejection_reason, rejection_category, date_of_joining, call_disposition, call_disposition_note, vendor_update_note, vendor_update_note_at, created_at, call_paid_at, call_due_at, match_score, match_score_breakdown, match_assessment, viewed_at, client_feedback, client_pass_reason, client_pass_note, client_offer_intent_at, client_note, share_review, ok_status, ok_thread, ok_reviewer, ok_asked_by, shortlisted_by, candidates(id, full_name, email, phone, current_location, expected_fixed_ctc, source_channel, acquisition_source, readiness_missing, category, sub_domain, total_experience_years, current_fixed_ctc, recruiter_assessment, work_mode, open_to_relocation, notice_period, segment_data, current_employer, current_job_title, career_timeline_resume, career_timeline_profile, owner_id, resume_file_url, stability_score, talent_micro_index, ai_summary, created_by, created_by_user, source)"
        )
        .eq("mandate_id", id)
    ),
    cvChecks: Promise.resolve(supabase.from("mandate_ai_matches").select("candidate_id, checks").eq("mandate_id", id)),
    screening: Promise.resolve(supabase.from("mandate_screening_answers").select("candidate_id").eq("mandate_id", id)),
    questions: Promise.resolve(supabase.from("mandate_screening_questions").select("id, question_text, answer_type, is_required, display_order").eq("mandate_id", id).order("display_order")),
    voices: Promise.resolve(supabase.from("application_voice_notes").select("candidate_id, audio_path, seconds, transcript_en, created_at").eq("mandate_id", id)),
    answers: Promise.resolve(supabase.from("mandate_application_answers").select("candidate_id, answer_text, answer_number, answer_bool, mandate_screening_questions(question_text, answer_type)").eq("mandate_id", id)),
    flags: Promise.resolve(supabase.from("recruiter_inbox").select("id, candidate_id, recruiter_id, call_round, profiles(full_name, email)").eq("mandate_id", id).eq("task_type", "CANDIDATE_CALL_REQUEST").eq("status", "open")),
    token: Promise.resolve(supabase.from("shortlist_tokens").select("token, first_opened_at, last_opened_at, open_count").eq("mandate_id", id).maybeSingle()),
    contacts: mandate.client_id ? Promise.resolve(supabase.from("client_contacts").select("id, full_name, email, is_primary").eq("client_id", mandate.client_id).order("is_primary", { ascending: false })) : Promise.resolve({ data: [] as { id: string; full_name: string; email: string | null; is_primary: boolean }[] }),
    resources: mandate.client_id ? Promise.resolve(supabase.from("client_resources").select("id, kind, name, url, storage_path, content_type").eq("client_id", mandate.client_id).order("created_at", { ascending: true })) : Promise.resolve({ data: [] as { id: string; kind: string; name: string; url: string | null; storage_path: string | null; content_type: string | null }[] }),
    stale: Promise.resolve(supabase.from("candidate_mandate_links").select(`${CLIENT_LINK_COLUMNS}, candidates(full_name)`).eq("mandate_id", id).limit(1000)),
    // Who applied to this role through the job link in the last 48 hours (the application log keeps one line per application).
    recentApplies: Promise.resolve(supabase.from("audit_log").select("entity_id").eq("action", "quick_apply_submitted").eq("detail->>mandate_id", id).gte("at", hoursAgoIso(48)).limit(500)),
    assignments: Promise.resolve(supabase.from("mandate_assignments").select("freelancer_id, profiles(id, full_name, email, role)").eq("mandate_id", id)),
    staff: Promise.resolve(supabase.from("profiles").select("id, full_name, email, role, can_review").order("full_name")),
    allCandidates: Promise.resolve(supabase.from("candidates").select("id, full_name, category, sub_domain, current_employer").order("created_at", { ascending: false }).limit(500)),
    sourced: Promise.resolve(supabase.from("mandate_sourced_profiles").select("id, linkedin_url, full_name, location, current_company, outreach_status, notes, created_at, promoted_candidate_id").eq("mandate_id", id).order("created_at", { ascending: false })),
  };

  // PublishMandateButton's own comment calls this a "recruiter-gated
  // publish step," but until now nothing actually enforced that -- any
  // signed-in staff role, including Partner, could flip a draft mandate
  // live behind only a plain window.confirm(). Fetched here and passed
  // down so the button can actually honor what it already claims to do.
  const viewerProfile = await q.viewer;
  const viewerRole = viewerProfile?.role ?? null;

  const { data: links } = await q.links;
  const { data: recentApplyRows } = await q.recentApplies;
  const pipelinePeople = new Set((links ?? []).map((l) => (l.candidates as unknown as { id?: string } | null)?.id).filter((v): v is string => !!v));
  // Only people who are still in this role's pipeline, so the number matches the list it opens.
  const recentApplicantIds = Array.from(new Set(((recentApplyRows ?? []) as { entity_id: string | null }[]).map((r) => r.entity_id).filter((v): v is string => !!v && pipelinePeople.has(v))));
  const { data: cvCheckRows } = await q.cvChecks;
  const cvChecksByCandidate = new Map(((cvCheckRows ?? []) as { candidate_id: string; checks: { must?: MandateCandidateRow["cv_checks"] } | null }[]).map((r) => [r.candidate_id, r.checks?.must ?? null]));
  // Last two jobs per person, from the structured CV facts, so a recruiter can screen without opening profiles.
  const rolesByCandidate = new Map<string, unknown>();
  const educationByCandidate = new Map<string, { degree: string | null; institution: string | null; year: string | null }[]>();
  {
    const ids = (links ?? []).map((l) => (l.candidates as unknown as { id: string } | null)?.id).filter((x): x is string => !!x);
    if (ids.length > 0) {
      const { data: factRows } = await supabase.from("candidate_cv_facts").select("candidate_id, roles:facts->roles, education:facts->education").in("candidate_id", ids);
      for (const f of (factRows ?? []) as unknown as { candidate_id: string; roles: unknown; education: unknown }[]) {
        rolesByCandidate.set(f.candidate_id, f.roles);
        if (Array.isArray(f.education)) educationByCandidate.set(f.candidate_id, f.education as { degree: string | null; institution: string | null; year: string | null }[]);
      }
    }
  }

  // Distinct candidate IDs already screened against this mandate, so the
  // table can show an Assessed / Not Assessed badge without a separate
  // round-trip per row.
  const { data: screeningRows } = await q.screening;
  const screenedCandidateIds = Array.from(new Set((screeningRows ?? []).map((r) => r.candidate_id)));

  const { data: applicationQuestions } = await q.questions;

  // Per-candidate answers to this mandate's Application Questions, so the
  // Board/Table views can show a quick-view popover on hover instead of
  // requiring a click into the candidate's profile just to see them.
  const { data: applicationAnswerRows } = await q.answers;

  const applicationAnswersByCandidate: Record<
    string,
    { question_text: string; answer_type: string; answer_text: string | null; answer_number: number | null; answer_bool: boolean | null }[]
  > = {};
  for (const row of applicationAnswerRows ?? []) {
    const q = row.mandate_screening_questions as unknown as { question_text: string; answer_type: string } | null;
    if (!q) continue;
    (applicationAnswersByCandidate[row.candidate_id] ??= []).push({
      question_text: q.question_text,
      answer_type: q.answer_type,
      answer_text: row.answer_text,
      answer_number: row.answer_number,
      answer_bool: row.answer_bool,
    });
  }

  // Batch-generate resume signed URLs in one Storage API call, same pattern
  // as the main Candidates list page -- lets the mandate Table/Board show a
  // "Preview resume" action per row without a recruiter having to open each
  // candidate's profile just to see the CV, and without firing a separate
  // signed-URL request per row.
  const resumePaths = Array.from(
    new Set(
      (links ?? [])
        .map((l) => (l.candidates as unknown as { resume_file_url: string | null } | null)?.resume_file_url)
        .filter((p): p is string => Boolean(p))
        .map((p) => p.replace(/^resumes\//, ""))
    )
  );
  const resumeUrlByPath: Record<string, string> = {};
  if (resumePaths.length > 0) {
    // 12hr expiry (was 1hr): recruiters keep a mandate's pipeline tab open
    // all day rather than reloading between candidates, and a 1hr-expired
    // signed URL meant "Preview" silently rendered Supabase's raw
    // InvalidJWT error response instead of the PDF (reported live -- CVs
    // for two candidates wouldn't open hours after the page was loaded).
    const { data: signedBatch } = await supabase.storage.from("resumes").createSignedUrls(resumePaths, 60 * 60 * 12);
    (signedBatch ?? []).forEach((s) => {
      if (s.signedUrl && !s.error && s.path) resumeUrlByPath[s.path] = s.signedUrl;
    });
  }
  const resumeSignedUrlByCandidate: Record<string, string> = {};
  for (const l of links ?? []) {
    const cand = l.candidates as unknown as { id: string; resume_file_url: string | null } | null;
    if (!cand?.resume_file_url) continue;
    const signedUrl = resumeUrlByPath[cand.resume_file_url.replace(/^resumes\//, "")];
    if (signedUrl) resumeSignedUrlByCandidate[cand.id] = signedUrl;
  }

  // Voice notes candidates added when they applied ("why do you suit this role?"), playable from the card.
  // This role's note wins; a note they left on another role still shows (labelled), and so does a WhatsApp voice note.
  const { data: voiceRows } = await q.voices;
  const linkCandidateIds = Array.from(new Set((links ?? []).map((l) => (l.candidates as unknown as { id: string } | null)?.id).filter((x): x is string => !!x)));
  const [{ data: otherVoiceRows }, { data: waVoiceRows }] = linkCandidateIds.length
    ? await Promise.all([
        supabase.from("application_voice_notes").select("candidate_id, audio_path, seconds, transcript_en, created_at, mandates(role_title, client_name)").in("candidate_id", linkCandidateIds).neq("mandate_id", id).order("created_at", { ascending: false }),
        supabase.from("whatsapp_messages").select("id, candidate_id, created_at").in("candidate_id", linkCandidateIds).eq("direction", "inbound").eq("raw_payload->>type", "audio").order("created_at", { ascending: false }).limit(300),
      ])
    : [{ data: [] }, { data: [] }];
  type OtherVoice = { candidate_id: string; audio_path: string; seconds: number | null; transcript_en: string | null; created_at: string; mandates: { role_title: string | null; client_name: string | null } | { role_title: string | null; client_name: string | null }[] | null };
  const otherVoices = (otherVoiceRows ?? []) as unknown as OtherVoice[];
  const voicePaths = [...(voiceRows ?? []).map((v) => v.audio_path as string), ...otherVoices.map((v) => v.audio_path)];
  const voiceUrlByPath: Record<string, string> = {};
  if (voicePaths.length > 0) {
    const { data: signedVoice } = await supabase.storage.from("application-voice").createSignedUrls(voicePaths, 60 * 60 * 12);
    (signedVoice ?? []).forEach((s) => {
      if (s.signedUrl && !s.error && s.path) voiceUrlByPath[s.path] = s.signedUrl;
    });
  }
  const voiceByCandidate: Record<string, { url: string; seconds: number | null; transcript: string | null; at: string; thisRole: boolean; role: string | null }> = {};
  for (const v of otherVoices) {
    const url = voiceUrlByPath[v.audio_path];
    const m = Array.isArray(v.mandates) ? v.mandates[0] : v.mandates;
    if (url && !voiceByCandidate[v.candidate_id]) voiceByCandidate[v.candidate_id] = { url, seconds: v.seconds, transcript: v.transcript_en, at: v.created_at, thisRole: false, role: [m?.role_title, m?.client_name].filter(Boolean).join(" at ") || null };
  }
  for (const v of voiceRows ?? []) {
    const url = voiceUrlByPath[v.audio_path as string];
    if (url) voiceByCandidate[v.candidate_id as string] = { url, seconds: (v.seconds as number | null) ?? null, transcript: (v.transcript_en as string | null) ?? null, at: v.created_at as string, thisRole: true, role: null };
  }
  // The latest AI call to each person on this role, for the chip on their row and the card on their profile.
  let aiCallByCandidate: Record<string, AiCallInfo> = {};
  try {
    const { data: aiRows } = await supabase
      .from("voice_calls")
      .select("candidate_id, status, created_at, started_at, last_attempt_at, duration_s, attempts, outcome")
      .eq("mandate_id", id)
      .order("created_at", { ascending: false })
      .limit(500);
    aiCallByCandidate = aiCallsByCandidate((aiRows ?? []) as Parameters<typeof aiCallsByCandidate>[0]);
  } catch (e) {
    console.error("AI call status failed", e);
  }
  // Calls this person already saved today, so the note box shows "Call saved today" after a reload too.
  const savedCallByCandidate = await savedCallNotes(supabase, viewerProfile?.id, Array.from(pipelinePeople));
  const waVoiceByCandidate: Record<string, { id: string; at: string; count: number }> = {};
  for (const w of (waVoiceRows ?? []) as { id: string; candidate_id: string; created_at: string }[]) {
    const cur = waVoiceByCandidate[w.candidate_id];
    if (cur) cur.count += 1;
    else waVoiceByCandidate[w.candidate_id] = { id: w.id, at: w.created_at, count: 1 };
  }

  // Open "Flag for call" requests for this mandate, so the flag button can
  // show a persistent "Flagged to <name>" state instead of reverting to the
  // static label after the toast disappears -- was confusing recruiters
  // into re-flagging the same candidate because nothing on screen showed
  // it had already been sent.
  const { data: openCallFlags } = await q.flags;
  const flaggedCallByCandidate: Record<
    string,
    { flagId: string; recruiterId: string; recruiterName: string; round: string | null }
  > = {};
  for (const f of openCallFlags ?? []) {
    const p = f.profiles as unknown as { full_name: string | null; email: string } | null;
    flaggedCallByCandidate[f.candidate_id] = {
      flagId: f.id,
      recruiterId: f.recruiter_id,
      recruiterName: p?.full_name?.trim() || p?.email || "teammate",
      round: f.call_round ?? null,
    };
  }

  const { data: existingToken } = await q.token;

  // Fetched here (not lazily on the client) so the "Email to Client" bulk
  // action's contact picker opens instantly with the list already in hand,
  // same reasoning as fetching allCandidates/allStaffProfiles above.
  const { data: clientContacts } = await q.contacts;
  // Who at the client has portal access (and pending invites), so access can be given from the role as well.
  const [{ data: portalInvites }, { data: portalUsers }] = mandate.client_id
    ? await Promise.all([
        supabase.from("client_invites").select("id, email, created_at, consumed_at").eq("client_id", mandate.client_id).order("created_at", { ascending: false }),
        supabase.from("client_users").select("id, email, full_name, created_at").eq("client_id", mandate.client_id),
      ])
    : [{ data: [] }, { data: [] }];

  // Client-level resource library (website, YouTube, profile PDF, etc.) --
  // shared across every mandate for this client, so it's fetched off
  // client_resources by client_id, not off the mandate itself. Surfaced as
  // a checklist in the "Email JD to candidates" flow (mandate-candidates-table.tsx).
  const { data: clientResources } = await q.resources;

  // Same staleness check the daily email digest runs, but instant here --
  // no need to wait for cron to see it once you're already on the page.
  //
  const { data: clientRows } = await q.stale;
  const checkedAt = new Date().getTime();
  const staleLinks = ((clientRows ?? []) as unknown as (ClientLink & { candidates: unknown })[]).filter((l) => isOverdue(l, checkedAt));

  const { data: assignments } = await q.assignments;
  const { data: allStaffProfiles } = await q.staff;

  const assignedStaff = (assignments ?? [])
    .map((a) => a.profiles as unknown as { id: string; full_name: string | null; email: string; role: string } | null)
    .filter((p): p is { id: string; full_name: string | null; email: string; role: string } => p !== null);


  // How each person got into the pipeline. Applied = they came in through the job link or form (they
  // answered this role's application questions, spent a priority credit, or registered/applied on the
  // jobs site) and no recruiter put them there. A recorded recruiter is shown by name. Older rows whose
  // origin was never recorded say so, rather than being guessed.
  const staffName = new Map((allStaffProfiles ?? []).map((p) => [p.id as string, { name: (p.full_name as string | null) || (p.email as string), role: p.role as string }]));
  // Who is already reaching out to whom, and who has been contacted at all, for everyone on this role.
  const paidByCandidate = await loadPaidCalls(supabase, linkCandidateIds);
  // Whoever's last call ended in "call later", and when it was promised for.
  const callBackByCandidate: Record<string, string> = {};
  {
    const ids = (links ?? []).map((l) => (l.candidates as unknown as { id: string } | null)?.id).filter((x): x is string => !!x);
    const seen = new Set<string>();
    for (let i = 0; i < ids.length; i += 100) {
      const { data: calls } = await supabase.from("call_log").select("candidate_id, outcome, call_back_at").in("candidate_id", ids.slice(i, i + 100)).order("created_at", { ascending: false });
      for (const c of (calls ?? []) as { candidate_id: string; outcome: string; call_back_at: string | null }[]) {
        if (seen.has(c.candidate_id)) continue;
        seen.add(c.candidate_id);
        if (c.outcome === "call_later" && c.call_back_at) callBackByCandidate[c.candidate_id] = c.call_back_at;
      }
    }
  }
  const claimsByCandidate = await loadClaimInfo(
    supabase,
    (links ?? []).map((l) => (l.candidates as unknown as { id?: string } | null)?.id).filter((v): v is string => !!v),
    viewerProfile?.id,
    (uid) => staffName.get(uid)?.name ?? "A teammate"
  ).catch(() => ({}));
  const SELF_SERVED = new Set(["quick_apply", "self_registration", "candidate_self_signup"]);
  function originOf(l: { added_by: string | null; match_source: string | null; call_paid_at: string | null; candidates: unknown }): { origin: "applied" | "team" | "ai" | "vendor" | "earlier"; label: string } {
    const cand = l.candidates as { id: string; created_by: string | null } | null;
    const adder = l.added_by ? staffName.get(l.added_by) : null;
    if (l.match_source === "ai_evidence") return { origin: "ai", label: adder ? `AI suggestion, added by ${adder.name}` : "AI suggestion, added" };
    if (l.added_by) {
      if (adder?.role === "freelancer") return { origin: "vendor", label: `Vendor: ${adder.name}` };
      const via = ({ role_card: "Matches", shortlist: "a list", recommended: "Recommended", prompt_search: "Smart search", bulk_upload: "a CV upload" } as Record<string, string>)[l.match_source ?? ""];
      return { origin: "team", label: `${adder ? `Added by ${adder.name}` : "Added by the team"}${via ? ` from ${via}` : ""}` };
    }
    const answered = !!(cand && (applicationAnswersByCandidate[cand.id]?.length ?? 0) > 0);
    const selfServed = !!(cand && cand.created_by && SELF_SERVED.has(cand.created_by) && l.match_source !== "pipeline_backfill");
    if (answered || l.call_paid_at || selfServed) return { origin: "applied", label: "Applied" };
    return { origin: "earlier", label: "Earlier pipeline" };
  }

  const linkedCandidateIds = new Set((links ?? []).map((l) => (l.candidates as unknown as { id: string } | null)?.id).filter(Boolean));
  const { data: allCandidates } = await q.allCandidates;
  const availableCandidates = (allCandidates ?? []).filter((c) => !linkedCandidateIds.has(c.id));

  // LinkedIn-sourced profiles for this mandate -- kept in their own table
  // (mandate_sourced_profiles), deliberately separate from the real pipeline
  // (candidate_mandate_links, above) and quick-apply Applicants.
  const { data: sourcedProfiles } = await q.sourced;

  // Health-strip math -- the same signals the mandates list page already
  // computes per row (Needs sourcing / Aging, no submissions / stale
  // feedback), reused here so "what's blocking this mandate" is answerable
  // in one glance instead of requiring a scroll through 10 panels to find
  // the relevant field. See mandates/page.tsx / mandates-grid.tsx for the
  // list-view equivalent of this logic.
  const pipelineCount = (links ?? []).length;
  const submittedCount = (links ?? []).filter((l) => clientPile(l) !== null).length;
  // Derived live from candidate_mandate_links, never a stored column --
  // single source of truth for "how many of this mandate's openings have
  // we actually filled" (see mandates.headcount / basic-details-panel.tsx).
  const placedCount = (links ?? []).filter((l) => l.stage === "placed").length;
  const daysOpenNum = daysOpen(mandate.created_at);

  const blockers: { label: string; tone: "warning" | "danger" }[] = [];
  if (assignedStaff.length === 0 && mandate.status !== "closed") {
    blockers.push({ label: "No recruiter/vendor staffed", tone: "danger" });
  }
  if (mandate.status === "open" && pipelineCount === 0 && daysOpenNum >= 3) {
    blockers.push({ label: "Needs sourcing", tone: "warning" });
  }
  if (mandate.status === "open" && daysOpenNum >= 21 && submittedCount === 0) {
    blockers.push({ label: "Aging, no submissions", tone: "warning" });
  }

  // Where the role stands, in facts: the furthest step anyone has reached with the client.
  const atStage = (stage: string) => (links ?? []).filter((l) => l.stage === stage).length;
  const offers = atStage("offer");
  const interviewing = atStage("client_interview");
  const clientPicked = atStage("client_shortlisted");
  const waitingOnClient = atStage("submitted");
  const roleStand =
    mandate.status !== "open" || pipelineCount === 0
      ? null
      : offers > 0
        ? `${offers} at offer stage`
        : interviewing > 0
          ? `${interviewing} at interview, no offer yet`
          : clientPicked > 0
            ? `${clientPicked} picked by the client, no interview yet`
            : waitingOnClient > 0
              ? `${waitingOnClient} with the client, no interview yet`
              : "nothing with the client yet";
  const overdueReplies = staleLinks?.length ?? 0;

  recordTiming("mandate", renderStart);

  // The one thing to do next, in order of what unblocks the mandate most.
  const staleNames = (staleLinks ?? []).map((l) => (l.candidates as unknown as { full_name: string } | null)?.full_name).filter((n): n is string => !!n).map(tidyName);
  let nextAction: NextActionItem | null = null;
  if (mandate.status === "open" && !mandate.is_archived) {
    if (assignedStaff.length === 0) nextAction = { text: "Nobody is working this mandate yet. Assign a recruiter.", href: "#staffing", cta: "Assign" };
    else if (staleNames.length > 0) nextAction = { text: `${mandate.client_name} has not given feedback on ${staleNames.slice(0, 2).join(", ")}${staleNames.length > 2 ? ` and ${staleNames.length - 2} more` : ""}, shared ${CLIENT_WAIT_DAYS}+ days ago. Follow up.` };
    else if (pipelineCount === 0) nextAction = { text: "No candidates yet. Review the best matches from the database and add the right ones.", href: "#best-matches", cta: "See matches" };
    else if (submittedCount === 0) nextAction = { text: "Shortlist the best and submit them to the client." };
  }

  // Warn before sharing someone who looks like people this client has already passed on.
  const passRefs: PassRef[] = [];
  const profById = new Map<string, { years: number | null; pay: number | null; industry: string | null; city: string | null }>();
  if (mandate.client_id) {
    const { data: clientRoles } = await supabase.from("mandates").select("id").eq("client_id", mandate.client_id);
    const roleIds = (clientRoles ?? []).map((m) => m.id as string);
    const { data: passRows } = roleIds.length
      ? await supabase.from("candidate_mandate_links").select("client_pass_reason, candidates(total_experience_years, expected_fixed_ctc, current_industry, current_location)").in("mandate_id", roleIds).eq("client_feedback", "not_interested").not("client_pass_reason", "is", null)
      : { data: [] };
    for (const r of (passRows ?? []) as unknown as { client_pass_reason: string; candidates: { total_experience_years: number | null; expected_fixed_ctc: number | null; current_industry: string | null; current_location: string | null } | { total_experience_years: number | null; expected_fixed_ctc: number | null; current_industry: string | null; current_location: string | null }[] | null }[]) {
      const c = Array.isArray(r.candidates) ? r.candidates[0] : r.candidates;
      passRefs.push({ reason: r.client_pass_reason, years: c?.total_experience_years != null ? Number(c.total_experience_years) : null, pay: c?.expected_fixed_ctc != null ? Number(c.expected_fixed_ctc) : null, industry: c?.current_industry ?? null, city: c?.current_location ?? null });
    }
    const unsharedIds = (links ?? []).filter((l) => !l.in_shortlist && !["rejected", "pulled_back", "placed"].includes(l.stage as string)).map((l) => (l.candidates as unknown as { id: string } | null)?.id).filter((x): x is string => !!x);
    if (passRefs.length > 0 && unsharedIds.length > 0) {
      const { data: profs } = await supabase.from("candidates").select("id, total_experience_years, expected_fixed_ctc, current_industry, current_location").in("id", unsharedIds);
      for (const c of (profs ?? []) as { id: string; total_experience_years: number | null; expected_fixed_ctc: number | null; current_industry: string | null; current_location: string | null }[]) {
        profById.set(c.id, { years: c.total_experience_years != null ? Number(c.total_experience_years) : null, pay: c.expected_fixed_ctc != null ? Number(c.expected_fixed_ctc) : null, industry: c.current_industry, city: c.current_location });
      }
    }
  }

  return (
    <div className="max-w-[1500px] mx-auto px-5 py-4">
      <Link href={backHref} className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 dark:text-slate-200">
        {backLabel}
      </Link>

      <div className="mt-2 flex flex-col items-start justify-between gap-3 md:flex-row md:gap-4">
        <div className="min-w-0 w-full md:w-auto">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[22px] md:text-[26px] leading-7 md:leading-8 font-semibold tracking-tight text-slate-900 dark:text-slate-100">{mandate.role_title}</h1>
            <Badge tone={mandate.status === "open" ? "success" : mandate.status === "draft" ? "warning" : "neutral"} size="sm" className="!normal-case !tracking-normal text-[13px]">
              {mandate.is_archived ? "Archived" : String(mandate.status).replace("_", " ").replace(/^./, (c: string) => c.toUpperCase())}
            </Badge>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
          <p className="text-[14px] text-slate-600 dark:text-slate-300" title={mandate.category ? `${String(mandate.category).replace("_", " ")}${mandate.sub_domain ? ` / ${mandate.sub_domain}` : ""}` : undefined}>
            {mandate.client_id ? (
              <Link href={`/clients/${mandate.client_id}`} className="font-medium text-teal-700 hover:underline dark:text-teal-300">
                {mandate.client_name}
              </Link>
            ) : (
              mandate.client_name
            )}
            {" · "}
            {mandate.city ?? "—"}
            {mandate.category ? ` · ${{ b2b_sales: "B2B Sales", b2c_sales: "B2C Sales", non_sales: "Non-Sales" }[String(mandate.category)] ?? String(mandate.category).replace("_", " ")}` : ""}
          </p>
          <div id="staffing"><MandateStaffingControl mandateId={id} initialAssigned={assignedStaff} allProfiles={allStaffProfiles ?? []} /></div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <HeaderMenu label="Share" icon={<Share2 className="h-3.5 w-3.5" />} primary>
            <p className="px-3 pb-0.5 pt-1 text-[12px] font-medium uppercase tracking-wide text-slate-400">Find candidates</p>
            {mandate.status === "open" && mandate.short_code && <CopyShareLinkButton shortCode={mandate.short_code} />}
            <ShareKitButton mandateId={id} />
            {viewerRole === "admin" && <PartnerAccessButton mandateId={id} />}
            <p className="px-3 pb-0.5 pt-2 text-[12px] font-medium uppercase tracking-wide text-slate-400">Show the client</p>
            <Link href="#sharing" className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-[14px] font-medium text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800">
              Client link and portal
            </Link>
          </HeaderMenu>
          <HeaderMenu label="More">
            <UrgentToggleButton mandateId={id} urgent={!!(mandate as { is_urgent?: boolean }).is_urgent} />
            {mandate.is_archived ? (
              <UnarchiveMandateButton mandateId={id} />
            ) : (
              <ArchiveMandateButton mandateId={id} currentStatus={mandate.status} headcount={mandate.headcount} placedCount={placedCount} />
            )}
            <div className="my-1 border-t border-slate-100 pt-1 dark:border-slate-800" />
            <DeleteMandateButton mandateId={id} roleTitle={mandate.role_title} />
          </HeaderMenu>
        </div>
      </div>

      {mandate.is_archived && (
        <div className="mt-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 px-4 py-3">
          <p className="text-[14px] font-medium text-slate-700 dark:text-slate-300">
            This mandate is archived -- real status is still &quot;{mandate.status.replace("_", " ")}
            &quot;{mandate.archived_reason ? ` (${mandate.archived_reason})` : ""}
          </p>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-0.5">
            {mandate.archived_at ? `Archived ${new Date(mandate.archived_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}. ` : ""}
            It won't show up in the active Mandates list, cron sweeps, or open-mandate counts until reactivated.
          </p>
        </div>
      )}

      {mandate.status === "draft" && (
        <PublishMandateButton
          mandateId={id}
          staffCount={assignedStaff.length}
          viewerRole={viewerRole}
          mustHavesCount={(mandate.must_haves ?? []).length}
          goodToHavesCount={(mandate.good_to_haves ?? []).length}
          mustHaves={mandate.must_haves ?? []}
          goodToHaves={mandate.good_to_haves ?? []}
        />
      )}

      {mandate.status === "open" &&
        ((mandate.must_haves ?? []).length === 0 || (mandate.good_to_haves ?? []).length === 0) && (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
            <p className="text-[14px] font-medium text-amber-900">
              This mandate went live before must-have / good-to-have criteria were required
            </p>
            <p className="text-[13px] text-amber-800 mt-0.5">
              Add both below (under &quot;Must haves / Good to haves&quot;) so candidate matching on this
              mandate can actually filter and score against something.
            </p>
          </div>
        )}

      {/* The next thing to do, and the role guide folded away. The counts are on the tabs below. */}
      {(nextAction || (mandate.status === "open" && !mandate.is_archived)) && (
        <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[14px] text-slate-700 dark:text-slate-200">
          {nextAction && (
            <span className="min-w-0">
              <span className="mr-1.5 font-semibold text-teal-700 dark:text-teal-300">Next:</span>
              {nextAction.text}
              {nextAction.href && <a href={nextAction.href} className="ml-2 font-medium text-teal-700 hover:underline dark:text-teal-300">{nextAction.cta ?? "Open"} →</a>}
            </span>
          )}
          {mandate.status === "open" && !mandate.is_archived && (
            <details className="ml-auto open:basis-full">
              <summary className="cursor-pointer text-[13px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200">Where this role stands</summary>
              <RolePlaybook mandateId={id} />
            </details>
          )}
        </div>
      )}

      <RoleKeyNumbers
        pipeline={pipelineCount}
        sent={submittedCount}
        placed={placedCount}
        headcount={mandate.headcount}
        daysOpen={daysOpenNum}
        status={mandate.status}
        applied48={recentApplicantIds.length}
        overdueText={roleStand && overdueReplies > 0 ? `No reply on ${overdueReplies} for ${CLIENT_WAIT_DAYS}+ days` : null}
        chips={(nextAction ? [] : blockers).map((b) => ({ label: b.label, danger: b.tone === "danger" }))}
      />


      <SmartSearchProvider mandateId={id} roleTitle={mandate.role_title} city={mandate.cities?.[0] ?? mandate.city ?? null}>
      <Tabs
        className="mt-3"
        items={[
          {
            key: "pipeline",
            tone: "teal",
            label: "Pipeline",
            blurb: "The people working on this role. Call them, fill in their details, then share the good ones with the client.",
            group: "main",
            icon: <Users className="h-3.5 w-3.5" />,
            badge: <span className="text-[13px] tabular-nums text-slate-400">{pipelineCount}</span>,
            content: (
        <>
        <Suspense fallback={null}><AiCallFeedback mandateId={id} /></Suspense>
        <MandateCandidatesView
          initialStage={initialStage}
          recentApplicantIds={recentApplicantIds}
          initialPerson={person}
          needsOk={!!mandate.needs_ok}
          reviewers={reviewersFrom(allStaffProfiles ?? [])}
          recruiters={recruitersFrom(allStaffProfiles ?? [])}
          staff={staffNames(allStaffProfiles ?? [])}
          roleReviewer={mandate.ok_reviewer ?? null}
          viewerId={viewerProfile?.id ?? null}
          rows={(links ?? [])
            .map((l) => {
              const cand = l.candidates as unknown as MandateCandidateRow["candidate"] | null;
              if (!cand) return null;
              return {
                id: l.id,
                stage: l.stage,
                in_shortlist: l.in_shortlist,
                ok_status: l.ok_status as MandateCandidateRow["ok_status"],
                ok_thread: l.ok_thread as MandateCandidateRow["ok_thread"],
                ok_reviewer: l.ok_reviewer as string | null,
                ok_asked_by: l.ok_asked_by as string | null,
                shortlisted_by: l.shortlisted_by as string | null,
                stage_source: l.stage_source,
                stage_updated_at: l.stage_updated_at,
                client_decision_at: l.client_decision_at,
                rejected_from_stage: l.rejected_from_stage,
                rejection_reason: l.rejection_reason ?? null,
                rejection_category: l.rejection_category ?? null,
                date_of_joining: l.date_of_joining,
                call_disposition: l.call_disposition ?? null,
                call_disposition_note: l.call_disposition_note ?? null,
                vendor_update_note: l.vendor_update_note ?? null,
                vendor_update_note_at: l.vendor_update_note_at ?? null,
                created_at: l.created_at,
                origin: originOf(l as never).origin,
                origin_label: originOf(l as never).label,
                ...(((cand as unknown as { created_by_user?: string | null }).created_by_user && staffName.get((cand as unknown as { created_by_user: string }).created_by_user)?.name) ? { uploader_name: staffName.get((cand as unknown as { created_by_user: string }).created_by_user)!.name } : {}),
                call_paid_at: l.call_paid_at ?? null,
                call_due_at: l.call_due_at ?? null,
                match_score: l.match_score ?? null,
                match_bucket: (((l.match_score_breakdown as { bucket?: string } | null)?.bucket as MandateCandidateRow["match_bucket"]) ?? null) as MandateCandidateRow["match_bucket"],
                match_assessment: (l.match_assessment as MandateCandidateRow["match_assessment"]) ?? null,
                viewed_at: l.viewed_at ?? null,
                share_review: (l.share_review as MandateCandidateRow["share_review"]) ?? null,
                cv_checks: cvChecksByCandidate.get(cand.id) ?? null,
                client_feedback: (l.client_feedback as MandateCandidateRow["client_feedback"]) ?? null,
                client_pass_reason: (l.client_pass_reason as string | null) ?? null,
                client_pass_note: (l.client_pass_note as string | null) ?? null,
                client_offer_intent_at: (l.client_offer_intent_at as string | null) ?? null,
                client_note: (l.client_note as string | null) ?? null,
                education: educationByCandidate.get(cand.id) ?? [],
                last_roles: lastTwoRoles(rolesByCandidate.get(cand.id), cand.career_timeline_profile, cand.career_timeline_resume),
                pass_patterns: l.in_shortlist ? [] : (profById.get(cand.id) ? passPatternsFor(profById.get(cand.id)!, passRefs) : []).map((p) => `${p.label} (${p.count} earlier pass${p.count === 1 ? "" : "es"}): ${p.detail}`),
                candidate: cand,
                screened: screenedCandidateIds.includes(cand.id),
              };
            })
            .filter((r): r is MandateCandidateRow => r !== null)
            // Candidates who paid for a recruiter call surface first, so the
            // promised call is not buried. Within each group, most recently
            // added to this mandate first -- the underlying query has no
            // ORDER BY, so without this candidates were showing up in
            // whatever arbitrary order Postgres happened to return them in.
            .sort((a, b) => {
              const priorityDiff = Number(!!b.call_paid_at) - Number(!!a.call_paid_at);
              if (priorityDiff !== 0) return priorityDiff;
              const aTime = a.created_at ? new Date(a.created_at).getTime() : 0;
              const bTime = b.created_at ? new Date(b.created_at).getTime() : 0;
              return bTime - aTime;
            })}
          applicationAnswersByCandidate={applicationAnswersByCandidate}
          resumeSignedUrlByCandidate={resumeSignedUrlByCandidate}
          voiceByCandidate={voiceByCandidate}
          waVoiceByCandidate={waVoiceByCandidate}
          aiCallByCandidate={aiCallByCandidate}
          savedCallByCandidate={savedCallByCandidate}
          flaggedCallByCandidate={flaggedCallByCandidate}
          claimsByCandidate={claimsByCandidate}
          paidByCandidate={paidByCandidate}
          callBackByCandidate={callBackByCandidate}
          mandateContext={{
            mandateId: id,
            role_title: mandate.role_title,
            role_cluster: mandate.role_cluster ?? null,
            category: mandate.category,
            sub_domains: mandate.sub_domains ?? (mandate.sub_domain ? [mandate.sub_domain] : []),
            sales_cycle: mandate.sales_cycle,
            deal_size_band: mandate.deal_size_band,
            deal_size_currency: mandate.deal_size_currency ?? "INR",
            customer_profile: mandate.customer_profile,
            jd_candidate_profile: mandate.jd_candidate_profile,
            must_haves: mandate.must_haves ?? [],
            team_handling: mandate.team_handling,
            team_size_band: mandate.team_size_band,
            work_mode: mandate.work_mode,
            cities: mandate.cities ?? (mandate.city ? [mandate.city] : []),
            client_name: mandate.client_name,
            screening_questions: mandate.screening_questions ?? [],
            clientId: mandate.client_id,
            clientContacts: clientContacts ?? [],
            clientResources: clientResources ?? [],
          }}
          teamMembers={allStaffProfiles ?? []}
          isAdmin={viewerRole === "admin"}
        />
        </>
            ),
          },
          {
            key: "submitted",
            tone: "indigo",
            label: "Submitted",
            blurb: "Everyone the client can see, in piles by where they stand: waiting, shortlisted, interview, offer, placed or passed (with the reason).",
            group: "main",
            icon: <Send className="h-3.5 w-3.5" />,
            badge: <span className="text-[13px] tabular-nums text-slate-400">{(links ?? []).filter((l) => clientPile(l) !== null).length}</span>,
            content: (
              <div className="space-y-5">
                <SubmittedBoard
                  mandateId={id}
                  mandateLabel={`${mandate.role_title} — ${mandate.client_name}`}
                  clientName={mandate.client_name ?? "the client"}
                  rows={(links ?? [])
                    .filter((l) => clientPile(l) !== null)
                    .map((l) => {
                      const c = l.candidates as unknown as { id: string; full_name: string | null; current_job_title: string | null; current_employer: string | null } | null;
                      return {
                        id: l.id as string,
                        candidateId: c?.id ?? "",
                        name: c?.full_name ?? "Candidate",
                        headline: [c?.current_job_title, c?.current_employer].filter(Boolean).join(" at "),
                        stage: l.stage as string,
                        inShortlist: !!l.in_shortlist,
                        clientFeedback: (l.client_feedback as string | null) ?? null,
                        passReason: (l.client_pass_reason as string | null) ?? null,
                        passNote: (l.client_pass_note as string | null) ?? null,
                        decisionAt: (l.client_decision_at as string | null) ?? null,
                        sharedAt: sharedAt(l),
                        joiningDate: (l.date_of_joining as string | null) ?? null,
                      };
                    })
                    .filter((r) => r.candidateId)}
                />
                <details className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                  <summary className="cursor-pointer text-[14px] font-semibold text-slate-700 dark:text-slate-200">See exactly what the client sees <span className="font-normal text-slate-400">(their portal view, read only)</span></summary>
                  <div className="mt-3"><SubmittedClientView mandateId={id} clientName={mandate.client_name ?? null} /></div>
                </details>
              </div>
            ),
          },
          {
            key: "best-matches",
            tone: "violet",
            label: "Matches",
            blurb: "People already in your database who fit this role, best first. Not in the pipeline yet. Add them, or share straight with the client.",
            group: "main",
            icon: <Sparkles className="h-3.5 w-3.5" />,
            content: (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-end gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <ScorePipelineButton mandateId={id} disabled={pipelineCount === 0} />
                    <Link href={`/mandates/${id}/matches`} className="text-[13px] font-medium text-teal-700 hover:underline dark:text-teal-300">
                      Custom search with extra criteria →
                    </Link>
                  </div>
                </div>
            <div className="space-y-6">
              {passRefs.length >= 2 && (() => {
                const n = new Map<string, number>();
                for (const r of passRefs) n.set(r.reason, (n.get(r.reason) ?? 0) + 1);
                const top = Array.from(n.entries()).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, c]) => `${passReasonLabel(k) ?? k.replace(/_/g, " ")} (${c})`);
                return <p className="rounded-xl bg-amber-50 px-4 py-2.5 text-[14px] text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">{mandate.client_name} has passed on {passRefs.length} {passRefs.length === 1 ? "person" : "people"} so far. Most often: {top.join(", ")}. Keep that in mind before you share.</p>;
              })()}
              <div id="best-matches"><Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />}><BestMatchesPanel mandateId={id} /></Suspense></div>
              <details className="rounded-ros-xl border border-slate-200 p-3 dark:border-slate-700">
                <summary className="cursor-pointer text-[14px] font-semibold text-slate-700 dark:text-slate-200">Detailed requirement check (the AI reads each CV against every must-have)</summary>
                <div className="mt-3">
                  <AiMatchesPanel mandateId={id} />
                </div>
              </details>
            </div>
              </div>
            ),
          },
          {
            key: "smart",
            tone: "sky",
            label: "Smart",
            blurb: "Describe who you want in your own words, like hunters from B2B SaaS, 5 to 8 years, Pune, and we search for them.",
            group: "main",
            icon: <Sparkles className="h-3.5 w-3.5" />,
            badge: <SmartBadge />,
            content: (
              <div className="space-y-4">
                {!mandate.is_archived && <SmartSearchBar />}
                <SmartSearchTab />
              </div>
            ),
          },
          {
            key: "voice",
            tone: "violet",
            label: "Voice agent",
            blurb: "An AI caller that rings candidates for you.",
            group: "more",
            icon: <Phone className="h-3.5 w-3.5" />,
            content: (
              <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />}>
                <VoiceAgentTab mandateId={id} canApprove={viewerRole === "admin" || viewerRole === "recruiter"} />
              </Suspense>
            ),
          },
            {
              key: "intake",
            tone: "amber",
              label: "Brief",
            blurb: "The role as the client described it: must-haves, pay, city.",
            group: "more",
              icon: <ClipboardList className="h-3.5 w-3.5" />,
              content: (
                <>
                  <MustHavesPanel
                    key={`${(mandate.must_haves ?? []).join("|")}#${(mandate.good_to_haves ?? []).join("|")}`}
                    mandateId={id}
                    initialMustHaves={mandate.must_haves ?? []}
                    initialGoodToHaves={mandate.good_to_haves ?? []}
                  />
                  <BasicDetailsPanel
                    mandateId={id}
                    initial={{
                      role_title: mandate.role_title,
                      client_name: mandate.client_name,
                      category: mandate.category,
                      sub_domains: mandate.sub_domains ?? (mandate.sub_domain ? [mandate.sub_domain] : []),
                      cities: mandate.cities ?? (mandate.city ? [mandate.city] : []),
                      budget_min: mandate.budget_min,
                      budget_max: mandate.budget_max,
                      experience_min: mandate.experience_min,
                      experience_max: mandate.experience_max,
                      status: mandate.status,
                      headcount: mandate.headcount,
                      practice_id: mandate.practice_id ?? null,
                      seniority_band: mandate.seniority_band ?? null,
                      role_cluster: (mandate as { role_cluster?: string | null }).role_cluster ?? null,
                    }}
                    placedCount={placedCount}
                  />
                  <PublicListingPanel
                    mandateId={id}
                    initialPrivateTerms={(mandate as { private_terms?: string[] | null }).private_terms}
                    initialPublicClientLabel={mandate.public_client_label}
                    initialShowPay={(mandate as { show_pay_on_listing?: boolean | null }).show_pay_on_listing ?? true}
                    budgetMin={mandate.budget_min ?? null}
                    budgetMax={mandate.budget_max ?? null}
                    clientName={mandate.client_name}
                  />
                  <GoldStandardPanel
                    mandateId={id}
                    initial={{
                      category: mandate.category,
                      hiring_reason: mandate.hiring_reason,
                      team_handling: mandate.team_handling,
                      team_size_band: mandate.team_size_band,
                      work_mode: mandate.work_mode,
                      working_days: mandate.working_days,
                      shift_timing: mandate.shift_timing,
                      requires_own_device: mandate.requires_own_device ?? false,
                      reporting_manager_title: mandate.reporting_manager_title,
                      company_size_band: mandate.company_size_band,
                      company_highlight_links: mandate.company_highlight_links ?? [],
                      sales_cycle: mandate.sales_cycle,
                      deal_size_currency: mandate.deal_size_currency,
                      deal_size_band: mandate.deal_size_band,
                      customer_profile: mandate.customer_profile,
                      expectation_3_month: mandate.expectation_3_month,
                      expectation_6_month: mandate.expectation_6_month,
                      expectation_1_year: mandate.expectation_1_year,
                      selling_style: mandate.selling_style,
                      preferred_industries: mandate.preferred_industries ?? [],
                      industries_sold_to: mandate.industries_sold_to ?? [],
                      languages_required: mandate.languages_required ?? [],
                      week_off: mandate.week_off ?? [],
                      week_off_type: mandate.week_off_type,
                      rotational_offs_per_week: mandate.rotational_offs_per_week,
                      mandatory_working_days: mandate.mandatory_working_days ?? [],
                      b2c_customer_types: mandate.b2c_customer_types ?? [],
                      client_profile: mandate.client_profile ?? [],
                    }}
                  />
                  <JobDescriptionPanel
                    mandateId={id}
                    initialHidePay={((mandate as { show_pay_on_listing?: boolean | null }).show_pay_on_listing ?? true) === false}
                    initial={{
                      jd_overview: mandate.jd_overview,
                      jd_responsibilities: mandate.jd_responsibilities,
                      jd_candidate_profile: mandate.jd_candidate_profile,
                      jd_compensation_benefits: mandate.jd_compensation_benefits,
                    }}
                    context={{
                      role_title: mandate.role_title,
                      category: mandate.category,
                      sub_domains: mandate.sub_domains ?? (mandate.sub_domain ? [mandate.sub_domain] : []),
                      cities: mandate.cities ?? (mandate.city ? [mandate.city] : []),
                      experience_min: mandate.experience_min,
                      experience_max: mandate.experience_max,
                      budget_min: mandate.budget_min,
                      budget_max: mandate.budget_max,
                      client_name: mandate.client_name,
                    }}
                  />
                  <FeeSchedulePanel mandateId={id} initial={(mandate.fee_tranche_template ?? []) as never} />
                </>
              ),
            },
            {
              key: "screening",
            tone: "emerald",
              label: "Screening",
            blurb: "What candidates are asked when they apply, and your own script for the screening call.",
            group: "more",
              icon: <ListChecks className="h-3.5 w-3.5" />,
              content: (
                <>
                  <ApplicationQuestionsPanel
                    mandateId={id}
                    initialQuestions={(applicationQuestions ?? []) as ApplicationQuestion[]}
                    context={{
                      role_title: mandate.role_title,
                      category: mandate.category,
                      sub_domains: mandate.sub_domains ?? (mandate.sub_domain ? [mandate.sub_domain] : []),
                      must_haves: mandate.must_haves ?? [],
                      good_to_haves: mandate.good_to_haves ?? [],
                      cities: mandate.cities ?? (mandate.city ? [mandate.city] : []),
                      work_mode: mandate.work_mode,
                      working_days: mandate.working_days,
                      shift_timing: mandate.shift_timing,
                      requires_own_device: mandate.requires_own_device ?? false,
                      jd_overview: mandate.jd_overview,
                      jd_candidate_profile: mandate.jd_candidate_profile,
                      sales_cycle: mandate.sales_cycle,
                      deal_size_band: mandate.deal_size_band,
                    }}
                  />
                  <ScreeningQuestionsPanel
                    mandateId={id}
                    initialQuestions={mandate.screening_questions ?? []}
                    context={{
                      role_title: mandate.role_title,
                      category: mandate.category,
                      sub_domains: mandate.sub_domains ?? (mandate.sub_domain ? [mandate.sub_domain] : []),
                      sales_cycle: mandate.sales_cycle,
                      deal_size_band: mandate.deal_size_band,
                      customer_profile: mandate.customer_profile,
                      jd_candidate_profile: mandate.jd_candidate_profile,
                      must_haves: mandate.must_haves ?? [],
                      team_handling: mandate.team_handling,
                      team_size_band: mandate.team_size_band,
                      work_mode: mandate.work_mode,
                      cities: mandate.cities ?? (mandate.city ? [mandate.city] : []),
                      shift_timing: mandate.shift_timing,
                      requires_own_device: mandate.requires_own_device ?? false,
                    }}
                  />
                </>
              ),
            },
            {
              key: "sourcing",
            tone: "orange",
              label: "Sourcing",
            blurb: "LinkedIn profiles you found by hand.",
            group: "more",
              icon: <Users className="h-3.5 w-3.5" />,
              content: (
                <>
                  <AlignCandidatesPanel mandateId={id} availableCandidates={availableCandidates} />
                  <LinkedInSourcedPanel mandateId={id} initialProfiles={(sourcedProfiles ?? []) as SourcedProfile[]} />
                </>
              ),
            },
            {
              key: "sharing",
            tone: "rose",
              label: "Sharing and client portal",
            blurb: "Client portal logins, applications from the jobs site, and the share link.",
            group: "more",
              icon: <Share2 className="h-3.5 w-3.5" />,
              content: (
                <>
                  <div id="sharing" className="rounded-ros-xl border border-teal-200 bg-teal-50/50 p-4 dark:border-teal-900 dark:bg-teal-950/20">
                    <h3 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">Client portal</h3>
                    <p className="mt-1 text-[14px] text-slate-600 dark:text-slate-300">
                      {mandate.client_name} signs in at jobs.staffanchor.com/client-portal to see this role and the candidates you share. The one-off shortlist link is further down.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {mandate.client_id && <PortalPreviewButton clientId={mandate.client_id} />}
                      {mandate.client_id && (
                        <Link href={`/clients/${mandate.client_id}`} className="rounded-ros-md border border-slate-300 bg-white px-3.5 py-1.5 text-[14px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200">
                          Manage portal access
                        </Link>
                      )}
                    </div>
                  </div>
                  {mandate.client_id && (
                    <ClientPortalAccessPanel clientId={mandate.client_id} clientName={mandate.client_name} initialInvites={portalInvites ?? []} initialUsers={portalUsers ?? []} />
                  )}
                  <QuickApplyFunnelPanel mandateId={id} />
                  <p className="rounded-lg bg-slate-50 px-3 py-2.5 text-[13px] text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                    The questions candidates answer when they apply are on the <b>Screening</b> tab. How the role is listed publicly (the company line and whether pay is shown) is on the <b>Brief</b> tab.
                  </p>
                  <ShortlistLinkPanel
                    mandateId={id}
                    existingToken={existingToken?.token ?? null}
                    firstOpenedAt={existingToken?.first_opened_at ?? null}
                    lastOpenedAt={existingToken?.last_opened_at ?? null}
                    openCount={existingToken?.open_count ?? 0}
                  />
                </>
              ),
            },
        ]}
      />
      </SmartSearchProvider>
    </div>
  );
}
