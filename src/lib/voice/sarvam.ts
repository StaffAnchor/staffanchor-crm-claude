import { parseCtcLakhs } from "@/lib/whatsapp-bot/parse";
import { emptyExtra, emptyProposal, type VoiceExtra, type VoiceOutcome, type VoiceVerdict } from "@/lib/voice/read";
import type { NormalizedEvent } from "@/lib/voice/provider";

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
  | "location_fit" | "shift_flexibility" | "reason_for_change" | "current_company_name" | "languages_spoken" | "role_answers",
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Reads Sarvam's call-end webhook. Sarvam's exact payload has not been seen yet, so this looks for the pieces by name
 * wherever they sit, and the webhook route keeps every raw payload so the first real one can be checked.
 */
export function parseSarvamCallEnd(body: unknown): SarvamEvent | null {
  if (!body || typeof body !== "object") return null;
  const vars = findVars(body);
  const providerCallId = findKey(body, ["interaction_id", "job_id", "attempt_id", "call_id", "id"]);
  if (!providerCallId) return null;
  const ident = findKey(body, ["user_identifier", "userIdentifier", "user_id_external"]);
  const duration = Number(findKey(body, ["duration_in_seconds", "duration_s", "duration"]) ?? NaN);
  const connectivity = (findKey(body, ["connectivity_status", "call_status", "status"]) ?? "").toLowerCase();
  const failure = (findKey(body, ["failure_reason"]) ?? "").toLowerCase();
  let status: NormalizedEvent["status"] = "completed";
  if (/no.?answer|not.?connected|unanswered/.test(connectivity) || /no.?answer|busy|unreachable/.test(failure)) status = "no_answer";
  else if (/fail|error/.test(connectivity) && !vars) status = "failed";
  return {
    providerCallId,
    callId: ident && UUID.test(ident) ? ident : undefined,
    status,
    durationS: Number.isFinite(duration) ? duration : undefined,
    transcript: findKey(body, ["transcript_text", "transcript"]),
    recordingUrl: findKey(body, ["audio_url", "recording_url"]),
    startedAt: findKey(body, ["start_datetime_iso", "started_at"]),
    endedAt: findKey(body, ["end_datetime_iso", "ended_at"]),
    vars: vars ? (Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, str(v) ?? ""])) as SarvamVars) : undefined,
  };
}

const NOTICE: Record<string, string> = { immediate_to_30_days: "Up to 30 days", "31_to_60_days": "31 to 60 days", "61_to_90_days": "61 to 90 days", more_than_90_days: "More than 90 days" };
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
  if (!unclear(v.team_management_experience)) (/^(2|3|4|5|6|7|8|9|10)|plus|more/.test(v.team_management_experience!) && !/under|less|0_|1_/.test(v.team_management_experience!) ? good : flags).push(`Team management: ${words(v.team_management_experience!)}`);
  if (!unclear(v.notice_period)) (v.notice_period === "immediate_to_30_days" ? good : flags).push(`Notice: ${NOTICE[v.notice_period!] ?? words(v.notice_period!)}`);
  const lf = (v.location_fit ?? "").toLowerCase();
  if (lf && !unclear(lf)) (/not|unwilling|cannot/.test(lf) ? flags : good).push(`Location: ${words(lf)}`);
  const sh = (v.shift_flexibility ?? "").toLowerCase();
  if (sh === "partial" || sh === "not_comfortable") flags.push(`Shifts and weekends: ${words(sh)}`);
  else if (sh === "comfortable") good.push("Fine with shifts and weekends");
  const weakFit = ctx.recommendation === "Not a Fit";
  if (weakFit) flags.push("The CRM's own match read says Not a Fit");

  if (d === "qualified" && flags.length === 0) return { decision: "call_now", headline: "Strong on the call: a person should call now", why: good.slice(0, 4) };
  if (d === "qualified") return { decision: "review", headline: "Qualified, with points to check on a call", why: [...flags, ...good].slice(0, 5) };
  if (d === "not_qualified") {
    return { decision: flags.length && !weakFit && flags.length < 2 ? "review" : "drop", headline: flags.length && !weakFit && flags.length < 2 ? "Close, one point to check" : "Did not meet the must-haves", why: (flags.length ? flags : ["The agent judged the basics not met."]).slice(0, 4) };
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
  if (!unclear(v.notice_period)) proposal.fields.notice_period = NOTICE[v.notice_period!] ?? words(v.notice_period!);
  if (!unclear(v.current_company_name)) proposal.fields.current_employer = v.current_company_name!.slice(0, 120);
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
  if (!unclear(v.team_management_experience)) bits.push(`Team management: ${words(v.team_management_experience!)}`);
  if (!unclear(v.current_team_size)) bits.push(`Team size: ${v.current_team_size}`);
  if (!unclear(v.shift_flexibility)) bits.push(`Shifts and weekends: ${words(v.shift_flexibility!)}`);
  if (!unclear(v.reason_for_change)) bits.push(`Reason for change: ${v.reason_for_change}`);
  const role = !unclear(v.role_answers) ? `Role questions: ${v.role_answers!.trim()}` : "";
  proposal.summary = [v.call_summary?.trim(), bits.join(". "), role].filter(Boolean).join("\n").slice(0, 1600);
  if (unclear(v.expected_fixed_ctc)) proposal.unclear.push("expected pay not stated");
  if (unclear(v.notice_period)) proposal.unclear.push("notice period not stated");
  return { proposal, extra, verdict: decideNext(v, extra, ctx) };
}

/** "tomorrow 2:30 PM" style text from the agent, as a time in India. Falls back to tomorrow 11 am. */
export function callbackFromText(text: string | null, now = new Date()): Date {
  const IST = 5.5 * 3600 * 1000;
  const local = new Date(now.getTime() + IST);
  const t = (text ?? "").toLowerCase();
  let dayShift = /tomorrow/.test(t) ? 1 : /today|tonight|this (evening|afternoon)/.test(t) ? 0 : 1;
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
  else if (/morning/.test(t)) hour = 10;
  const target = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + dayShift, hour, minute) - IST;
  // A time already past today rolls to tomorrow.
  if (target <= now.getTime()) dayShift += 1;
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + dayShift, hour, minute) - IST);
}
