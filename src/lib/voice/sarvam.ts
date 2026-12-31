import { parseCtcLakhs, parseNoticePeriod } from "@/lib/whatsapp-bot/parse";
import { emptyExtra, emptyProposal, type VoiceExtra, type VoiceObservations, type VoiceOutcome, type VoiceVerdict } from "@/lib/voice/read";
import type { NormalizedEvent } from "@/lib/voice/provider";
import { whereToSay, type CallPlan } from "@/lib/voice/plan";

// Everything specific to Sarvam in one place. Sarvam dials from a campaign: we hand it a list (a CSV whose columns map onto
// the agent's variables) and it reports each finished call to our webhook with the variables the agent filled in after the
// call. The agent and its variable names live in Sarvam; the names below must match them exactly.

/** The columns of the call list, and how Sarvam maps them onto the agent's call-start variables. */
export const COHORT_COLUMNS = ["phone", "call_id", "user_name", "role_title", "work_location", "hiring_company", "candidate_cv_summary", "role_brief"] as const;
export type CohortRow = Record<(typeof COHORT_COLUMNS)[number], string>;

export const COHORT_TRANSFORMATION = {
  phone_number: { column_name: "phone", country_code: "IN" },
  // Our own voice_calls id comes back with the result, so a result is matched to its call without guessing.
  user_identifier: { column_name: "call_id" },
  app_variables: {
    user_name: { column_name: "user_name" },
    role_title: { column_name: "role_title" },
    work_location: { column_name: "work_location" },
    hiring_company: { column_name: "hiring_company" },
    candidate_cv_summary: { column_name: "candidate_cv_summary" },
    role_brief: { column_name: "role_brief" },
  },
} as const;

const csvCell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
export function buildCohortCsv(rows: CohortRow[]): string {
  const head = COHORT_COLUMNS.join(",");
  return [head, ...rows.map((r) => COHORT_COLUMNS.map((k) => csvCell((r[k] ?? "").replace(/\s+/g, " ").trim())).join(","))].join("\n") + "\n";
}

/** What the agent fills in after a call. These are the agent's own variable names. */
export type SarvamVars = Partial<Record<
  | "call_summary" | "screening_disposition" | "open_to_opportunities" | "callback_time" | "do_not_call"
  | "team_management_experience" | "current_team_size" | "notice_period" | "current_fixed_ctc" | "expected_fixed_ctc"
  | "location_fit" | "shift_flexibility" | "reason_for_change" | "current_company_name" | "languages_spoken" | "role_answers"
  | "current_city" | "similar_role_years" | "total_experience_years" | "current_variable_ctc" | "offers_in_hand"
  | "communication_clarity" | "answer_specificity" | "hesitation_level",
  string
>>;

export type SarvamEvent = NormalizedEvent & { callId?: string; vars?: SarvamVars };

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : undefined);

/** Finds the first object anywhere in the payload that carries the agent's result variables. */
function findVars(node: unknown, depth = 0): Record<string, unknown> | null {
  if (!node || typeof node !== "object" || depth > 6) return null;
  const o = node as Record<string, unknown>;
  if (!Array.isArray(node) && ("screening_disposition" in o || "call_summary" in o)) return o;
  for (const v of Object.values(o)) {
    const hit = findVars(v, depth + 1);
    if (hit) return hit;
  }
  return null;
}

/** First string value stored under any of these keys, anywhere in the payload. */
function findKey(node: unknown, keys: string[], depth = 0): string | undefined {
  if (!node || typeof node !== "object" || depth > 6) return undefined;
  const o = node as Record<string, unknown>;
  for (const k of keys) {
    const s = str(o[k]);
    if (s) return s;
  }
  for (const v of Object.values(o)) {
    const hit = findKey(v, keys, depth + 1);
    if (hit) return hit;
  }
  return undefined;
}

/** A time as an ISO string. A plain "YYYY-MM-DD HH:mm:ss" with no zone is India time, which is what Sarvam reports. */
function isoTime(raw?: string): string | undefined {
  if (!raw) return undefined;
  const t = raw.trim();
  const plain = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/.exec(t);
  const ms = Date.parse(plain ? `${plain[1]}T${plain[2]}${plain[2].length === 5 ? ":00" : ""}+05:30` : t);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Reads Sarvam's call-end webhook. Sarvam's exact payload has not been seen yet, so this looks for the pieces by name
 * wherever they sit, and the webhook route keeps every raw payload so the first real one can be checked.
 */
export function parseSarvamCallEnd(body: unknown): SarvamEvent | null {
  if (!body || typeof body !== "object") return null;
  const vars = findVars(body);
  // The one-call API reports "attempt_id" (the id its create call returned) and echoes our own id inside webhook_config.metadata.
  const providerCallId = findKey(body, ["attempt_id", "interaction_id", "job_id", "call_id", "id"]);
  if (!providerCallId) return null;
  const meta = (body as { webhook_config?: { metadata?: { call_id?: unknown } } }).webhook_config?.metadata?.call_id;
  const ident = (typeof meta === "string" ? meta : undefined) ?? findKey(body, ["user_identifier", "userIdentifier", "user_id_external"]);
  const turns = (body as { interaction_transcript?: unknown }).interaction_transcript;
  const transcriptFromTurns = Array.isArray(turns)
    ? turns.map((t) => t as { role?: unknown; en_text?: unknown }).filter((t) => typeof t.en_text === "string").map((t) => `${t.role === "user" ? "Candidate" : "Agent"}: ${t.en_text}`).join("\n")
    : undefined;
  const duration = Number(findKey(body, ["duration_in_seconds", "duration_s", "duration"]) ?? NaN);
  const connectivity = (findKey(body, ["connectivity_status", "call_status", "status"]) ?? "").toLowerCase();
  const failure = (findKey(body, ["failure_reason"]) ?? "").toLowerCase();
  let status: NormalizedEvent["status"] = "completed";
  if (/no.?answer|not.?connected|unanswered|^busy$/.test(connectivity) || /no.?answer|busy|unreachable/.test(failure)) status = "no_answer";
  else if (/fail|error/.test(connectivity) && !vars) status = "failed";
  // Sarvam writes the start as local India time without a zone, for example "2026-12-31 12:07:11". An explicit ISO time wins.
  const startIso = isoTime(findKey(body, ["start_datetime_iso", "started_at", "start_datetime"]));
  const endIso = isoTime(findKey(body, ["end_datetime_iso", "ended_at", "end_datetime"])) ?? (startIso && Number.isFinite(duration) ? new Date(new Date(startIso).getTime() + duration * 1000).toISOString() : undefined);
  return {
    providerCallId,
    callId: ident && UUID.test(ident) ? ident : undefined,
    status,
    durationS: Number.isFinite(duration) ? duration : undefined,
    transcript: transcriptFromTurns || findKey(body, ["transcript_text", "transcript"]),
    failure: failure || undefined,
    recordingUrl: findKey(body, ["audio_url", "recording_url"]),
    startedAt: startIso,
    endedAt: endIso,
    vars: vars ? (Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, str(v) ?? ""])) as SarvamVars) : undefined,
  };
}

/**
 * The notice period, from either shape the agent can return: its older fixed choices (immediate_to_30_days, 31_to_60_days,
 * over_60_days) or the person's own words ("60 days", "two months"). A label for the profile is given only from their own
 * words, because a fixed choice is a range and would put a wrong exact value on the profile.
 */
const NOTICE_CHOICE: Record<string, { days: number; text: string }> = {
  immediate_to_30_days: { days: 30, text: "up to 30 days" },
  "31_to_60_days": { days: 60, text: "31 to 60 days" },
  over_60_days: { days: 90, text: "over 60 days" },
  "61_to_90_days": { days: 90, text: "61 to 90 days" },
  more_than_90_days: { days: 120, text: "more than 90 days" },
};
const OPTION_DAYS: Record<string, number> = { Immediate: 0, "15 days": 15, "30 days": 30, "60 days": 60, "90 days": 90, "90+ days": 120 };
export function noticeOf(raw?: string): { days: number | null; text: string; label: string | null } {
  const t = (raw ?? "").trim();
  if (!t || /^(unclear|unknown|none|n\/?a)$/i.test(t)) return { days: null, text: "", label: null };
  const choice = NOTICE_CHOICE[t.toLowerCase()];
  if (choice) return { days: choice.days, text: choice.text, label: null };
  const label = parseNoticePeriod(t);
  return label ? { days: OPTION_DAYS[label], text: label.toLowerCase(), label } : { days: null, text: t.replace(/_/g, " "), label: null };
}
const unclear = (s?: string) => !s || /^(unclear|unknown|none|n\/?a)$/i.test(s.trim());
const words = (s: string) => s.replace(/_/g, " ");

/**
 * After a call: should a human call this person? It points, it never rejects anyone: "drop" only means no human call is
 * needed, and a recruiter can always open the profile and call anyway.
 */
export function decideNext(v: SarvamVars, extra: VoiceExtra, ctx: { recommendation?: string | null } = {}): VoiceVerdict {
  const d = (v.screening_disposition ?? "").toLowerCase();
  const open = (v.open_to_opportunities ?? "").toLowerCase();
  if (extra.doNotCall) return { decision: "never", headline: "Asked not to be called again", why: ["Marked do not call on every future campaign."] };
  if (extra.answered === "wrong_person") return { decision: "check_number", headline: "Wrong person answered", why: ["Check the phone number before trying again."] };
  if (extra.answered === "not_now") return { decision: "callback", headline: `Asked to be called ${extra.callbackTime ?? "later"}`, why: ["A callback is booked on the Chaser list."] };
  if (extra.answered === "voicemail" || extra.answered === "unclear") return { decision: "agent_retry", headline: "Not reached properly", why: ["The agent will try again in the next calling window."] };
  if (d === "not_interested" || open === "no") {
    return { decision: "drop", headline: "Not looking for a change", why: [!unclear(v.reason_for_change) ? `Reason: ${v.reason_for_change}` : "No human call needed."] };
  }

  const flags: string[] = [];
  const good: string[] = [];
  // Team management is not judged here: the call no longer asks about it, and most roles do not need it. Notice period is a
  // point to check only when it is long (over 60 days); up to 30 days is a plus and 31 to 60 is neither.
  const notice = noticeOf(v.notice_period);
  if (notice.days !== null) {
    if (notice.days <= 30) good.push(`Notice: ${notice.text}`);
    else if (notice.days > 60) flags.push(`Notice: ${notice.text}`);
  }
  const lf = (v.location_fit ?? "").toLowerCase();
  if (lf && !unclear(lf)) (/not|unwilling|cannot/.test(lf) ? flags : good).push(`Location: ${words(lf)}`);
  const sh = (v.shift_flexibility ?? "").toLowerCase();
  if (sh === "partial" || sh === "not_comfortable") flags.push(`Shifts and weekends: ${words(sh)}`);
  else if (sh === "comfortable") good.push("Fine with shifts and weekends");
  const weakFit = ctx.recommendation === "Not a Fit";
  if (weakFit) flags.push("The earlier CRM match read said Not a Fit");

  if (d === "qualified" && flags.length === 0) return { decision: "call_now", headline: "Strong on the call: a person should call now", why: good.slice(0, 4) };
  if (d === "qualified") return { decision: "review", headline: "Qualified, with points to check on a call", why: [...flags, ...good].slice(0, 5) };
  if (d === "not_qualified") {
    // "Do not call" is kept for a clear knockout the person stated themselves (they cannot do the location). Anything else the
    // agent did not like is a judgement call for a recruiter, with the reasons, never a silent drop.
    if (/not|unwilling|cannot/.test(lf) && !/unclear/.test(lf)) return { decision: "drop", headline: "Cannot do the location", why: [`Location: ${words(lf)}`, ...flags].slice(0, 4) };
    return { decision: "review", headline: "The agent saw a possible mismatch: you decide", why: (flags.length ? flags : ["Read the summary and the role answers before deciding."]).slice(0, 4) };
  }
  return { decision: "review", headline: "Spoke, but the result is unclear", why: ["Read the summary before deciding."] };
}

/** The agent's result variables, turned into what the rest of the CRM already stores from a call. */
export function outcomeFromVars(v: SarvamVars, ctx: { recommendation?: string | null } = {}): VoiceOutcome {
  const proposal = emptyProposal();
  const extra: VoiceExtra = emptyExtra();

  const d = (v.screening_disposition ?? "").toLowerCase();
  extra.answered = d === "wrong_person" ? "wrong_person" : d === "callback_requested" ? "not_now" : d === "voicemail_left" ? "voicemail" : d === "incomplete" || !d ? "unclear" : "spoke";
  extra.callbackTime = unclear(v.callback_time) ? null : v.callback_time!.slice(0, 120);
  extra.doNotCall = (v.do_not_call ?? "").toLowerCase() === "yes";

  const cur = !unclear(v.current_fixed_ctc) ? parseCtcLakhs(v.current_fixed_ctc!, { allowZero: true }) : null;
  const exp = !unclear(v.expected_fixed_ctc) ? parseCtcLakhs(v.expected_fixed_ctc!) : null;
  if (cur != null) proposal.fields.current_fixed_ctc = cur;
  if (exp != null) proposal.fields.expected_fixed_ctc = exp;
  const noticeLabel = noticeOf(v.notice_period).label;
  if (noticeLabel) proposal.fields.notice_period = noticeLabel;
  if (!unclear(v.current_company_name)) proposal.fields.current_employer = v.current_company_name!.slice(0, 120);
  if (!unclear(v.current_city)) proposal.fields.current_location = v.current_city!.replace(/\s+/g, " ").trim().slice(0, 80);
  const totalYears = !unclear(v.total_experience_years) ? Number.parseFloat(v.total_experience_years!.replace(/[^0-9.]/g, "")) : NaN;
  if (Number.isFinite(totalYears) && totalYears > 0 && totalYears < 60) proposal.fields.total_experience_years = totalYears;
  const variable = !unclear(v.current_variable_ctc) ? parseCtcLakhs(v.current_variable_ctc!, { allowZero: true }) : null;
  if (variable != null) proposal.fields.current_variable_ctc = variable;
  if (!unclear(v.offers_in_hand)) proposal.otherOffers = v.offers_in_hand!.slice(0, 200);
  const lf = (v.location_fit ?? "").toLowerCase();
  if (/relocat|willing/.test(lf)) proposal.fields.open_to_relocation = "Yes";
  else if (/not|unwilling|cannot/.test(lf) && !/unclear/.test(lf)) proposal.fields.open_to_relocation = "No";

  const open = (v.open_to_opportunities ?? "").toLowerCase();
  if (d === "not_interested" || open === "no") proposal.interest = { level: "not_interested", reason: !unclear(v.reason_for_change) ? v.reason_for_change!.slice(0, 160) : null };
  else if (d === "qualified" && open === "yes") proposal.interest = { level: "interested", reason: null };
  else if (open === "yes") proposal.interest = { level: "maybe", reason: null };
  if (open === "yes") proposal.openness = "Looking";
  else if (open === "no") proposal.openness = "Not now";

  // The recruiter-facing summary: the agent's own summary plus the answers that have no profile field.
  const bits: string[] = [];
  if (!unclear(v.shift_flexibility)) bits.push(`Shifts and weekends: ${words(v.shift_flexibility!)}`);
  if (!unclear(v.reason_for_change)) bits.push(`Reason for change: ${v.reason_for_change}`);
  if (!unclear(v.similar_role_years)) bits.push(`Years in this kind of role: ${v.similar_role_years}`);
  const role = !unclear(v.role_answers) ? `Role questions: ${v.role_answers!.trim()}` : "";
  proposal.summary = [v.call_summary?.trim(), bits.join(". "), role].filter(Boolean).join("\n").slice(0, 1600);
  if (unclear(v.expected_fixed_ctc)) proposal.unclear.push("expected pay not stated");
  if (noticeOf(v.notice_period).days === null) proposal.unclear.push("notice period not stated");
  // Only when the person actually spoke: a hint from the words of the call, never part of the verdict.
  const pick = <T extends string>(x: string | undefined, allowed: readonly T[]): T | null => (allowed as readonly string[]).includes((x ?? "").trim().toLowerCase()) ? ((x ?? "").trim().toLowerCase() as T) : null;
  const clarity = pick(v.communication_clarity, ["clear", "okay", "hard_to_follow"] as const);
  const specificity = pick(v.answer_specificity, ["specific", "mixed", "vague"] as const);
  const hesitation = pick(v.hesitation_level, ["low", "some", "high"] as const);
  const observations: VoiceObservations | undefined = extra.answered === "spoke" && clarity && specificity && hesitation ? { clarity, specificity, hesitation } : undefined;
  return { proposal, extra, verdict: decideNext(v, extra, ctx), ...(observations ? { observations } : {}) };
}

/** "tomorrow 2:30 PM" style text from the agent, as a time in India. Falls back to tomorrow 11 am. */
export function callbackFromText(text: string | null, now = new Date()): Date {
  const IST = 5.5 * 3600 * 1000;
  const local = new Date(now.getTime() + IST);
  // "two thirty" is read as 2:30 in case the agent wrote the time in words.
  const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
  const MIN: Record<string, string> = { thirty: "30", fifteen: "15", "forty five": "45", "forty-five": "45" };
  const t = (text ?? "").toLowerCase().replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b(?:\s+(thirty|fifteen|forty[ -]five))?/g, (_, h: string, m?: string) => `${NUM[h]}${m ? ":" + MIN[m] : ""}`);
  const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const named = DAYS.findIndex((d) => t.includes(d) || t.includes(d.slice(0, 3) + " ") || t.endsWith(d.slice(0, 3)));
  let dayShift = /day after tomorrow/.test(t) ? 2 : /tomorrow/.test(t) ? 1 : /today|tonight|this (evening|afternoon)/.test(t) ? 0 : 1;
  if (named >= 0 && !/tomorrow|today/.test(t)) dayShift = (named - local.getUTCDay() + 7) % 7; // 0 = today, if the time is still ahead
  let hour = 11;
  let minute = 0;
  const m = t.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
  if (m) {
    hour = Number(m[1]);
    minute = m[2] ? Number(m[2]) : 0;
    if (m[3] === "pm" && hour < 12) hour += 12;
    if (m[3] === "am" && hour === 12) hour = 0;
    if (!m[3] && hour >= 1 && hour <= 7) hour += 12; // "2:30" on a work call means the afternoon
    if (hour > 23) hour = 11;
  } else if (/evening/.test(t)) hour = 18;
  else if (/afternoon/.test(t)) hour = 15;
  else if (/morning/.test(t)) hour = 11;
  const at = (shift: number) => new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + shift, hour, minute) - IST);
  // A time already past rolls forward: a named weekday by a week, anything else by a day.
  if (at(dayShift).getTime() <= now.getTime()) dayShift += named >= 0 && !/tomorrow|today/.test(t) ? 7 : 1;
  return at(dayShift);
}

/** The values the agent is told at the start of a call. The names match the agent's own variables in Sarvam. */
export function buildCallVariables(
  plan: CallPlan,
  cand: { current_job_title: string | null; current_employer: string | null; total_experience_years: number | null },
  camp: { name_company: boolean; role_brief: string | null }
): Record<string, string> {
  const summary: string[] = [];
  if (cand.current_job_title || cand.current_employer) summary.push(`Currently ${[cand.current_job_title, cand.current_employer && `at ${cand.current_employer}`].filter(Boolean).join(" ")}`);
  if (cand.total_experience_years != null) summary.push(`About ${cand.total_experience_years} years of experience`);
  return {
    user_name: plan.firstName,
    role_title: plan.roleTitle,
    work_location: plan.cities.join(" or "),
    // Only when this campaign may name the company; the agent still keeps it back until the person is open.
    hiring_company: camp.name_company ? (plan.companyName ?? "") : "",
    candidate_cv_summary: summary.join(". "),
    role_brief: camp.role_brief ?? "",
  };
}

/**
 * What the general profile agent is told. call_purpose says why the call is happening. A paid call never names the company;
 * a call started from the CRM names it only when the role's company may be named, and the agent still holds it back until
 * the person says they are open.
 */
export function buildProfileVariables(
  plan: CallPlan,
  cand: { current_job_title: string | null; current_employer: string | null; total_experience_years: number | null },
  camp: { name_company: boolean; role_brief: string | null },
  purpose: "paid_profile" | "role_screening",
  known: { pitch?: string | null; city?: string | null } = {}
): Record<string, string> {
  return {
    ...buildCallVariables(plan, cand, camp),
    // One city when the person already lives in one of the role's cities; a short list otherwise.
    work_location: whereToSay(plan.cities, known.city),
    hiring_company: purpose === "paid_profile" || !camp.name_company ? "" : plan.companyName ?? "",
    call_purpose: purpose,
    // What the agent says about the role right after it names the company. A paid profile call is about the person, not one role.
    role_pitch: purpose === "paid_profile" ? "" : (known.pitch ?? "").replace(/\s+/g, " ").trim(),
    // What the CRM already knows, so the agent confirms it instead of asking again.
    candidate_city: (known.city ?? "").replace(/\s+/g, " ").trim(),
    // Did they apply for this role, or were they found by a recruiter. Sent only to agent versions that know the two
    // variables (4 and up), so an older version is never given something it does not define.
    ...(Number(process.env.SARVAM_PROFILE_AGENT_VERSION ?? 0) >= 4
      ? { contact_type: purpose === "paid_profile" ? "applied" : plan.contactType ?? "sourced", found_via: purpose === "paid_profile" || plan.contactType === "applied" ? "" : plan.foundVia ?? "on a job portal" }
      : {}),
  };
}
