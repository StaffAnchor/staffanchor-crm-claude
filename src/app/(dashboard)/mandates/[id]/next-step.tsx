"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Clock, Mail, Phone, PhoneOff, ThumbsDown, Users, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { ClaimInfo } from "@/lib/claims";
import type { PaidCall } from "@/lib/paid-calls";
import { callName } from "@/lib/display";
import { OK_SAYS, type OkEntry, type OkStatus, type Reviewer } from "@/lib/needs-ok";
import { ClaimBar } from "./claim-bar";
import CallWithAiButton from "./call-with-ai-button";

// One box per person that answers two questions: whose turn is it, and what do I press.
// One filled button at most; everything that is not the next step sits under "More".
const base = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-50";
const main = `${base} bg-teal-600 text-white hover:bg-teal-700`;
const plain = `${base} bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-600`;
const danger = `${base} bg-white text-rose-700 ring-1 ring-rose-300 hover:bg-rose-50 dark:bg-slate-900 dark:ring-rose-800`;
const solidRed = `${base} bg-rose-600 text-white hover:bg-rose-700`;
// The round buttons: one look, colour says what kind of step it is. Teal = the next good step, violet = another person or the AI,
// amber = later, rose = a no, grey = a note about the call.
const pill = "inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-[14px] font-semibold shadow-sm ring-1 transition disabled:cursor-not-allowed disabled:opacity-50";
const pillGo = `${pill} bg-teal-600 text-white ring-teal-700 hover:bg-teal-700`;
const pillAsk = `${pill} bg-violet-100 text-violet-900 ring-violet-200 hover:bg-violet-200 dark:bg-violet-950 dark:text-violet-200 dark:ring-violet-800`;
const pillLater = `${pill} bg-amber-100 text-amber-900 ring-amber-200 hover:bg-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:ring-amber-800`;
const pillNo = `${pill} bg-white text-rose-700 ring-rose-300 hover:bg-rose-50 dark:bg-slate-900 dark:text-rose-300 dark:ring-rose-800`;
const pillNote = `${pill} bg-slate-100 text-slate-800 ring-slate-200 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:ring-slate-700`;
const field = "rounded-lg border border-slate-300 px-2 py-1.5 dark:border-slate-600 dark:bg-slate-900";
const DAY = 86_400_000;

// 10 am India time on the chosen day.
function callBackAt(days: number): string {
  const ist = new Date(Date.now() + 5.5 * 3_600_000 + days * DAY);
  ist.setUTCHours(10, 0, 0, 0);
  return new Date(ist.getTime() - 5.5 * 3_600_000).toISOString();
}

export type Verdict = { title: string; tone: "good" | "bad" | "plain"; alert?: string | null; checks: string[]; good: string[] };

export function ReviewHistory({ thread }: { thread: OkEntry[] }) {
  return (
    <ul className="space-y-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
      {thread.map((e, i) => (
        <li key={i} className="text-[13px] leading-snug text-slate-700 dark:text-slate-300">
          <span className="font-semibold">{e.name?.split(" ")[0] ?? "Someone"}</span> {e.action === "ok" && !thread.some((x) => x.action === "ask") ? "assigned this person" : OK_SAYS[e.action]}{e.note && <>: {e.note}</>}
          <span className="text-slate-400"> · {new Date(e.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
        </li>
      ))}
    </ul>
  );
}

export type OkChange = { ok_status: OkStatus; ok_thread: OkEntry[]; ok_reviewer: string | null; ok_asked_by: string | null };

export default function NextStep({
  linkId, candidateId, mandateId, name, phone, stage, inShortlist, logged, detailsDone, itemsLeft, toConfirm, clientFeedback, followUp,
  paid, claim, isAdmin, busy, status, thread, reviewerId, askedById, names, roleNeedsOk, isReviewer, canDecide, choices, recruiters, defaultChoice,
  verdict, onShortlist, onDetails, onShare, onReject, onDeclined, onChange, onDecided,
}: {
  linkId: string;
  candidateId: string;
  mandateId: string;
  name: string;
  phone: string | null;
  stage: string;
  inShortlist: boolean;
  logged: boolean;
  detailsDone: boolean;
  itemsLeft: number;
  toConfirm: string;
  clientFeedback: string | null;
  followUp: string | null;
  paid?: PaidCall;
  claim?: ClaimInfo;
  isAdmin: boolean;
  busy: boolean;
  status: OkStatus | null;
  thread: OkEntry[];
  reviewerId: string | null;
  askedById: string | null;
  names: Record<string, string>;
  roleNeedsOk: boolean;
  isReviewer: boolean;
  canDecide: boolean;
  choices: Reviewer[];
  recruiters: Reviewer[];
  defaultChoice: string | null;
  onShortlist: () => void;
  onDetails: () => void;
  onShare: () => void;
  onReject: () => void;
  /** They said no on the call: closes them on this role as "candidate declined after call". */
  onDeclined: () => void;
  onChange: (next: OkChange) => void;
  verdict: Verdict | null;
  onDecided: (said: string) => void;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [writing, setWriting] = useState<null | "check" | "ask" | "assign" | "later" | "paid">(null);
  const [why, setWhy] = useState(false);
  const [history, setHistory] = useState(false);
  const [saving, setSaving] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [sendTo, setSendTo] = useState<string | null>(null);

  const reviewer = choices.find((c) => c.id === (picked ?? defaultChoice)) ?? choices[0];
  const recruiter = recruiters.find((c) => c.id === (sendTo ?? askedById)) ?? recruiters[0];
  const approver = names[reviewerId ?? ""] ?? reviewer?.name ?? "your admin";
  const toName = recruiter?.name ?? "the recruiter";
  const withName = names[askedById ?? ""] ?? toName;
  const first = callName(name);
  const off = busy || saving;
  const owed = !!paid && paid.state !== "called";
  const ready = logged && detailsDone;
  const early = stage === "sourced" || stage === "screened";
  const last = thread[thread.length - 1];

  async function review(action: "ask" | "ok" | "check" | "answer") {
    setSaving(true);
    setSaid(null);
    const other = action === "ask" ? reviewer?.id : action === "answer" ? null : recruiter?.id;
    const { data, error } = await createClient().rpc("link_ok", { p_link: linkId, p_action: action, p_note: text.trim() || null, p_reviewer: other ?? null });
    setSaving(false);
    if (error) return setSaid({ ok: false, text: error.message.replace(/^NEEDS_OK:\s*/, "") });
    setText("");
    setWriting(null);
    onChange(data as OkChange);
    // Sending someone for review is also the internal shortlist.
    if (action === "ask" && early) onShortlist();
    router.refresh();
    onDecided(action === "ask" ? `${first} sent to ${reviewer?.name}.` : action === "answer" ? `Your answer on ${first} is sent.` : action === "check" ? `${first} sent to ${toName} to check.` : status === null ? `${first} assigned to ${toName}.` : `${first}: go ahead sent to ${toName}.`);
  }

  async function logCall(body: Record<string, unknown>, saved: string) {
    setSaving(true);
    setSaid(null);
    const res = await fetch("/api/calls/log", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ candidateId, mandateId, ...body }) });
    const d = (await res.json().catch(() => ({}))) as { error?: string; whatsapp?: { sent?: boolean } | null };
    setSaving(false);
    if (!res.ok) return setSaid({ ok: false, text: d.error ?? "That did not save. Try again." });
    setSaid({ ok: true, text: `${saved}${d.whatsapp?.sent ? " A WhatsApp went to them saying we tried." : ""}` });
    setWriting(null);
    setText("");
    router.refresh();
  }

  const callRow = (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {phone ? <a href={`tel:${phone}`} className={plain}><Phone className="h-4 w-4" /> {phone}</a> : <span className="text-[14px] text-slate-400">No phone number</span>}
        <button type="button" disabled={off} onClick={() => void logCall({ outcome: "no_answer" }, "Saved: no answer.")} className={plain}>No answer</button>
        <button type="button" disabled={off} aria-expanded={writing === "later"} onClick={() => setWriting(writing === "later" ? null : "later")} className={plain}>Call later</button>
      </div>
      {writing === "later" && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-slate-500">When?</span>
          {([["Tomorrow", 1], ["In 2 days", 2], ["Next week", 7]] as const).map(([label, days]) => (
            <button key={label} type="button" disabled={off} onClick={() => void logCall({ outcome: "call_later", callBackAt: callBackAt(days) }, `Saved: call back ${label.toLowerCase()}, 10 am.`)} className={plain}>{label}</button>
          ))}
        </div>
      )}
    </div>
  );
  const box = (placeholder: string) => <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} autoFocus placeholder={placeholder} className={`w-full text-[14px] ${field}`} />;
  const pick = (label: string, value: string | undefined, list: Reviewer[], set: (v: string) => void) =>
    list.length > 1 && (
      <label className="flex items-center gap-2 text-[14px] text-slate-700 dark:text-slate-300">
        {label}
        <select value={value} onChange={(e) => set(e.target.value)} className={field}>
          {list.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
    );
  const detailsBtn = (cls: string) => <button type="button" onClick={onDetails} className={cls}>{ready ? "Call & details" : `Call & fill details${itemsLeft > 0 ? ` · ${itemsLeft} left` : ""}`}</button>;
  const shareBtn = (cls: string, locked = false) => <button type="button" disabled={off || locked} title={locked ? `Needs ${approver}'s OK first` : undefined} onClick={onShare} className={cls}>Share with client</button>;
  const rejectBtn = (cls: string) => <button type="button" disabled={off} onClick={onReject} className={cls}>Reject</button>;
  const checkBtn = <button type="button" disabled={off || !recruiter} onClick={() => setWriting("check")} className={plain}>Check first</button>;
  const bad = verdict?.tone === "bad";
  const goBtn = <button type="button" disabled={off || !recruiter} onClick={() => void review("ok")} className={bad ? plain : main}>{bad ? "Go ahead anyway" : "Go ahead"}</button>;
  // A recruiter on a role that needs an OK sends the person to the reviewer instead of shortlisting directly.
  const needsAskNow = !canDecide && roleNeedsOk && !isReviewer && status === null;
  const askBtnRound = !canDecide && reviewer ? <button type="button" disabled={off} onClick={() => setWriting("ask")} className={roleNeedsOk ? pillGo : pillAsk}><Users className="h-4 w-4" /> {roleNeedsOk ? `Send to ${reviewer.name}` : `Second opinion: ${reviewer.name}`}</button> : null;
  const askBtn = (cls: string) => reviewer && <button type="button" disabled={off} onClick={() => setWriting("ask")} className={cls}>{status === "ok" ? "Send back to" : "Send to"} {reviewer.name}</button>;

  // Decide the one headline, the one line under it, and the buttons. The buttons keep the same order everywhere;
  // only which one is filled changes, so a recruiter learns one screen whether or not a role needs an OK.
  let title = "";
  let detail: string | null = null;
  let actions: React.ReactNode = null;
  let tone = "text-slate-900 dark:text-slate-100";
  const note = (e: OkEntry | undefined) => (e?.note ? `“${e.note}”` : null);

  if (inShortlist) {
    title = clientFeedback ? `Client said: ${clientFeedback.replace(/_/g, " ")}` : "With the client";
    detail = clientFeedback ? null : "Waiting for their feedback.";
    actions = <><button type="button" onClick={onShare} className={main}>WhatsApp summary for client</button>{followUp && !clientFeedback && <a href={followUp} data-claim-handled className={plain}><Mail className="h-4 w-4" /> Follow up with client</a>}</>;
  } else if (owed) {
    title = `${first} paid for a call`;
    detail = "Call them, then note what you discussed.";
    actions = <button type="button" disabled={off} onClick={() => setWriting("paid")} className={main}>Paid call done</button>;
  } else if (canDecide) {
    if (status === "waiting") {
      title = `${names[askedById ?? ""] ?? "Your recruiter"} is waiting for your answer`;
      detail = note(last);
    } else if (status === "check") {
      title = `With ${withName} to check`;
      detail = note(last);
    } else if (status === "ok") {
      title = `With ${withName} to call and share`;
    } else {
      title = `Next for ${first}`;
      detail = null;
    }
    const assignBtn = <button type="button" disabled={off || !recruiter} onClick={() => setWriting("assign")} className={bad ? plain : main}>Assign to {toName}</button>;
    actions = <>{status === null ? assignBtn : status !== "ok" && goBtn}{status !== null && checkBtn}{rejectBtn(bad && status !== "ok" ? solidRed : danger)}{shareBtn(plain)}{detailsBtn(plain)}</>;
  } else {
    // The recruiter's view.
    const needsAsk = status === null && roleNeedsOk && !isReviewer;
    const locked = !isReviewer && (status === "waiting" || status === "check" || needsAsk);
    const canAsk = !isReviewer && (status === null || status === "ok");
    const handedOver = status === "ok" && !thread.some((e) => e.action === "ask");
    const dropIt = bad && !logged && status === null;
    const filled = status === "waiting" || status === "check" ? null : needsAsk ? "ask" : dropIt ? "reject" : ready ? "share" : "details";
    if (status === "check") {
      title = `${approver} wants you to check`;
      detail = note([...thread].reverse().find((e) => e.action === "check"));
      tone = "text-violet-800 dark:text-violet-300";
    } else if (status === "waiting") {
      title = `Waiting for ${approver}`;
      detail = "Nothing to do until they answer.";
      tone = "text-amber-800 dark:text-amber-300";
    } else if (needsAsk) {
      title = `Send to ${reviewer?.name ?? "a reviewer"} first`;
      detail = `This role needs ${approver}'s OK before sharing.`;
    } else if (dropIt) {
      title = "Reject, or confirm on a call";
      detail = "If the data looks wrong, call before deciding.";
    } else {
      title = ready ? "Ready to share" : logged ? "Finish the details" : `Call ${first}`;
      detail = `${status !== "ok" ? "" : handedOver ? `${approver} assigned this to you. ` : `${approver} said go ahead. `}${status === "ok" && last?.note ? `“${last.note}” ` : ""}${ready ? "Call and details are done." : toConfirm ? `Confirm ${toConfirm}.` : ""}`.trim() || null;
    }
    actions = <>{detailsBtn(filled === "details" ? main : plain)}{shareBtn(filled === "share" ? main : plain, locked)}{canAsk && askBtn(filled === "ask" ? main : plain)}{rejectBtn(filled === "reject" ? solidRed : danger)}</>;
  }
  // The simple view: what to do with this profile, then what happened on the call. Used whenever no review is in progress.
  const simple = !inShortlist && !owed && status === null;
  const roundActions = (
    <div className="space-y-3">
      <div>
        <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-slate-500">1 · What now?</p>
        <div className="flex flex-wrap items-center gap-2">
          {phone ? <a href={`tel:${phone}`} title={phone} className={pillGo}><Phone className="h-4 w-4" /> Call now</a> : <span className={`${pill} bg-slate-100 text-slate-400 ring-slate-200`}><Phone className="h-4 w-4" /> No number</span>}
          <CallWithAiButton candidateId={candidateId} mandateId={mandateId} hasPhone={!!phone} round />
          <button type="button" disabled={off} aria-expanded={writing === "later"} onClick={() => setWriting(writing === "later" ? null : "later")} className={pillLater}><Clock className="h-4 w-4" /> Call later</button>
          <button type="button" disabled={off} onClick={onReject} className={pillNo}><X className="h-4 w-4" /> Reject</button>
        </div>
        {phone && <p className="mt-1.5 text-[13px] tabular-nums text-slate-500">{phone}</p>}
        {writing === "later" && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-[13px] text-slate-500">When?</span>
            {([["Tomorrow", 1], ["In 2 days", 2], ["Next week", 7]] as const).map(([label, days]) => (
              <button key={label} type="button" disabled={off} onClick={() => void logCall({ outcome: "call_later", callBackAt: callBackAt(days) }, `Saved: call back ${label.toLowerCase()}, 10 am.`)} className={pillLater}>{label}</button>
            ))}
          </div>
        )}
      </div>
      <div>
        <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-slate-500">2 · After you spoke</p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={off} onClick={() => void logCall({ outcome: "no_answer" }, "Saved: didn't pick up.")} className={pillNote}><PhoneOff className="h-4 w-4" /> Didn&apos;t pick up</button>
          <button type="button" disabled={off} onClick={() => { void logCall({ outcome: "not_interested" }, "Saved: not interested."); onDeclined(); }} className={pillNo}><ThumbsDown className="h-4 w-4" /> Not interested</button>
          <button type="button" disabled={off} onClick={onReject} className={pillNo}><X className="h-4 w-4" /> Pass</button>
          {canDecide
            ? <button type="button" disabled={off || !recruiter} onClick={() => setWriting("assign")} title={`${toName} takes over, calls, then shares, rejects or sends back to you`} className={pillAsk}><Users className="h-4 w-4" /> Assign to {toName}</button>
            : askBtnRound}
          {!needsAskNow && <button type="button" disabled={off} onClick={onShortlist} className={pillGo}><Check className="h-4 w-4" /> Shortlist</button>}
        </div>
      </div>
    </div>
  );
  const verdictTone = verdict?.tone === "bad" ? "text-rose-700 dark:text-rose-400" : verdict?.tone === "good" ? "text-emerald-700 dark:text-emerald-400" : "text-slate-900 dark:text-slate-100";

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
      {verdict && (
        <div className={`rounded-xl px-3.5 py-2.5 ${verdict.tone === "bad" ? "bg-rose-50 dark:bg-rose-950/30" : verdict.tone === "good" ? "bg-emerald-50 dark:bg-emerald-950/30" : "bg-amber-50 dark:bg-amber-950/20"}`}>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${verdict.tone === "bad" ? "bg-rose-500" : verdict.tone === "good" ? "bg-emerald-500" : "bg-amber-500"}`} />
            <p className={`text-[15px] font-bold ${verdictTone}`}>{verdict.title}</p>
            {(verdict.checks[0] ?? verdict.good[0]) && <span className="min-w-0 flex-1 truncate text-[13px] text-slate-600 dark:text-slate-300">{verdict.checks[0] ?? verdict.good[0]}</span>}
            {verdict.checks.length + verdict.good.length > 1 && (
              <button type="button" aria-expanded={why} onClick={() => setWhy((v) => !v)} className="ml-auto text-[13px] font-semibold text-teal-700 hover:underline dark:text-teal-300">
                {why ? "Hide" : `Why · ${verdict.checks.length + verdict.good.length}`}
              </button>
            )}
          </div>
          {verdict.alert && <p className="mt-2 rounded-lg bg-rose-600 px-2.5 py-1.5 text-[13px] font-semibold leading-snug text-white">{verdict.alert}</p>}
          {why && (
            <div className="mt-2 space-y-2">
              {verdict.checks.length > 0 && (
                <ul aria-label="To check" className="flex flex-wrap gap-1.5">
                  {verdict.checks.map((x) => <li key={x} className="rounded-lg bg-white px-2 py-1 text-[13px] leading-snug text-slate-800 ring-1 ring-amber-300 dark:bg-slate-900 dark:text-slate-200 dark:ring-amber-800"><span aria-hidden className="mr-1 font-bold text-amber-600">!</span>{x}</li>)}
                </ul>
              )}
              {verdict.good.length > 0 && (
                <p className="text-[13px] leading-snug text-slate-700 dark:text-slate-300"><span aria-hidden className="mr-1 font-bold text-emerald-600">✓</span>{verdict.good.join(" · ")}</p>
              )}
            </div>
          )}
        </div>
      )}
      <div>
        <p className={`text-[17px] font-semibold ${tone}`}>{title}</p>
        {detail && <p className="mt-0.5 text-[14px] text-slate-600 dark:text-slate-300">{detail}</p>}
      </div>

      {writing === "check" ? (
        <div className="space-y-2">
          {pick("Send to", recruiter?.id, recruiters, setSendTo)}
          {box(`What should ${toName} check? For example: revenue quota and last year's achievement`)}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={off || !text.trim()} onClick={() => void review("check")} className={main}>Send to {toName}</button>
            <button type="button" onClick={() => setWriting(null)} className={plain}>Cancel</button>
          </div>
        </div>
      ) : writing === "assign" ? (
        <div className="space-y-2">
          {pick("Assign to", recruiter?.id, recruiters, setSendTo)}
          {box(`Anything ${toName} should know? (optional)`)}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={off} onClick={() => void review("ok")} className={main}>Assign to {toName}</button>
            <button type="button" onClick={() => setWriting(null)} className={plain}>Cancel</button>
          </div>
        </div>
      ) : writing === "ask" ? (
        <div className="space-y-2">
          {pick("Ask", reviewer?.id, choices, setPicked)}
          {box("Anything to tell them? (optional)")}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={off} onClick={() => void review("ask")} className={main}>Send to {reviewer?.name}</button>
            <button type="button" onClick={() => setWriting(null)} className={plain}>Cancel</button>
          </div>
        </div>
      ) : writing === "paid" ? (
        <div className="space-y-2">
          {box("What did you discuss? A line or two.")}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={off || text.trim().length < 30} onClick={() => void logCall({ outcome: "reached", note: text.trim() }, "Saved: paid call done.")} className={main}>Save</button>
            <button type="button" onClick={() => setWriting(null)} className={plain}>Cancel</button>
            {text.trim().length < 30 && <span className="text-[13px] text-slate-400">{30 - text.trim().length} more characters</span>}
          </div>
        </div>
      ) : (
        <>
          {simple ? (
            <>
              {roundActions}
              <details className="group">
                <summary className="cursor-pointer text-[13px] font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200">More options</summary>
                {actions && <div className="mt-2 flex flex-wrap items-center gap-2">{actions}</div>}
              </details>
            </>
          ) : (
            <>
              {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
              {!inShortlist && callRow}
            </>
          )}
          {!canDecide && !inShortlist && status === "check" && (
            <div className="space-y-2">
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="What did you find?" className={`w-full text-[14px] ${field}`} />
              <button type="button" disabled={off || !text.trim()} onClick={() => void review("answer")} className={main}>Send back to {approver}</button>
            </div>
          )}
        </>
      )}

      {said && <p role="status" className={`text-[13px] font-medium ${said.ok ? "text-emerald-700" : "text-rose-600"}`}>{said.text}</p>}

      {thread.length > 0 && (
        <button type="button" aria-expanded={history} onClick={() => setHistory((v) => !v)} className="text-[13px] font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200">{history ? "Hide history" : `History (${thread.length})`}</button>
      )}
      {history && <ReviewHistory thread={thread} />}
      <ClaimBar candidateId={candidateId} mandateId={mandateId} name={name} info={claim} isAdmin={isAdmin} />
    </div>
  );
}
