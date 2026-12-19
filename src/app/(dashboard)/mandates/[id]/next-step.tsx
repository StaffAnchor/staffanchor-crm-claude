"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Mail, Phone } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { ClaimInfo } from "@/lib/claims";
import type { PaidCall } from "@/lib/paid-calls";
import { callName } from "@/lib/display";
import { OK_SAYS, type OkEntry, type OkStatus, type Reviewer } from "@/lib/needs-ok";
import { ClaimBar } from "./claim-bar";

// One box per person that answers two questions: whose turn is it, and what do I press.
// One filled button at most; everything that is not the next step sits under "More".
const base = "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-[14px] font-semibold disabled:opacity-60";
const main = `${base} bg-teal-600 text-white hover:bg-teal-700`;
const plain = `${base} bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-600`;
const danger = `${base} bg-white text-rose-700 ring-1 ring-rose-300 hover:bg-rose-50 dark:bg-slate-900 dark:ring-rose-800`;
const field = "rounded-lg border border-slate-300 px-2 py-1.5 dark:border-slate-600 dark:bg-slate-900";
const DAY = 86_400_000;

// 10 am India time on the chosen day.
function callBackAt(days: number): string {
  const ist = new Date(Date.now() + 5.5 * 3_600_000 + days * DAY);
  ist.setUTCHours(10, 0, 0, 0);
  return new Date(ist.getTime() - 5.5 * 3_600_000).toISOString();
}

export type OkChange = { ok_status: OkStatus; ok_thread: OkEntry[]; ok_reviewer: string | null; ok_asked_by: string | null };

export default function NextStep({
  linkId, candidateId, mandateId, name, phone, stage, inShortlist, logged, detailsDone, itemsLeft, toConfirm, notAFit, redFlag, clientFeedback, followUp,
  paid, claim, isAdmin, busy, status, thread, reviewerId, askedById, names, roleNeedsOk, isReviewer, canDecide, choices, recruiters, defaultChoice,
  onShortlist, onDetails, onShare, onReject, onChange,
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
  notAFit: boolean;
  redFlag?: string;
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
  onChange: (next: OkChange) => void;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [writing, setWriting] = useState<null | "check" | "ask" | "later" | "paid">(null);
  const [more, setMore] = useState(false);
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
  }

  async function logCall(body: Record<string, unknown>, saved: string) {
    setSaving(true);
    setSaid(null);
    const res = await fetch("/api/calls/log", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ candidateId, ...body }) });
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    setSaving(false);
    if (!res.ok) return setSaid({ ok: false, text: d.error ?? "That did not save. Try again." });
    setSaid({ ok: true, text: saved });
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
  const shareBtn = (cls: string) => <button type="button" disabled={off} onClick={onShare} className={cls}>Share with client</button>;
  const rejectBtn = (label: string) => <button type="button" disabled={off} onClick={onReject} className={danger}>{label}</button>;
  const checkBtn = (cls: string) => <button type="button" disabled={off || !recruiter} onClick={() => setWriting("check")} className={cls}>Check first</button>;
  const goBtn = <button type="button" disabled={off || !recruiter} onClick={() => void review("ok")} className={main}>Go ahead</button>;
  const askBtn = (label: string, cls: string) => reviewer && <button type="button" disabled={off} onClick={() => setWriting("ask")} className={cls}>{label}</button>;

  // Decide the one headline, the one line under it, and the buttons.
  let title = "";
  let detail: string | null = null;
  let actions: React.ReactNode = null;
  let tone = "text-slate-900 dark:text-slate-100";
  const moreItems: React.ReactNode[] = [];
  const note = (e: OkEntry | undefined) => (e?.note ? `“${e.note}”` : null);

  if (inShortlist) {
    title = clientFeedback ? `Client said: ${clientFeedback.replace(/_/g, " ")}` : "With the client";
    detail = clientFeedback ? null : "Waiting for their feedback.";
    actions = followUp && !clientFeedback ? <a href={followUp} data-claim-handled className={main}><Mail className="h-4 w-4" /> Follow up with client</a> : null;
  } else if (owed) {
    title = `${first} paid for a call`;
    detail = "Call them, then note what you discussed.";
    actions = <button type="button" disabled={off} onClick={() => setWriting("paid")} className={main}>Paid call done</button>;
    moreItems.push(callRow);
  } else if (canDecide) {
    if (status === "waiting") {
      title = `${names[askedById ?? ""] ?? "Your recruiter"} is waiting for your answer`;
      detail = note(last);
      actions = <>{goBtn}{checkBtn(plain)}{rejectBtn("Reject")}</>;
    } else if (status === "check") {
      title = `With ${withName} to check`;
      detail = note(last);
      actions = <>{goBtn}{rejectBtn("Reject")}</>;
      moreItems.push(checkBtn(plain));
    } else if (status === "ok") {
      title = `With ${withName} to call and share`;
      actions = <>{checkBtn(plain)}{rejectBtn("Reject")}</>;
    } else {
      title = `Send ${first} to ${toName}?`;
      detail = `Go ahead: ${toName} calls and shares. Check first: ${toName} confirms and comes back to you.`;
      actions = <>{goBtn}{checkBtn(plain)}{rejectBtn("Reject")}</>;
    }
    moreItems.push(callRow, <div key="own" className="flex flex-wrap gap-2">{detailsBtn(plain)}{shareBtn(plain)}{early && <button type="button" disabled={off} onClick={onShortlist} className={plain}>Shortlist</button>}</div>);
  } else if (status === "check") {
    title = `${approver} wants you to check`;
    detail = note([...thread].reverse().find((e) => e.action === "check"));
    tone = "text-violet-800 dark:text-violet-300";
    actions = null;
    moreItems.push(callRow, <div key="c" className="flex flex-wrap gap-2">{detailsBtn(plain)}{rejectBtn("Reject")}</div>);
  } else if (status === "waiting") {
    title = `Waiting for ${approver}`;
    detail = "Nothing to do until they answer.";
    tone = "text-amber-800 dark:text-amber-300";
    moreItems.push(callRow, <div key="w" className="flex flex-wrap gap-2">{detailsBtn(plain)}{rejectBtn("Reject")}</div>);
  } else if (status !== "ok" && roleNeedsOk && !isReviewer) {
    title = `Send to ${reviewer?.name ?? "a reviewer"} first`;
    detail = `This role needs ${approver}'s OK before sharing.`;
    actions = <>{askBtn(`Send to ${reviewer?.name}`, main)}{rejectBtn("Reject")}</>;
    moreItems.push(callRow, <div key="s" className="flex flex-wrap gap-2">{detailsBtn(plain)}</div>);
  } else if (notAFit && !logged && status !== "ok") {
    title = "Not a fit";
    detail = redFlag ?? "If the data looks wrong, call and confirm.";
    tone = "text-rose-700";
    actions = <>{rejectBtn("Reject")}{detailsBtn(plain)}</>;
    moreItems.push(callRow, <div key="n" className="flex flex-wrap gap-2">{askBtn(`Ask ${reviewer?.name}`, plain)}{shareBtn(plain)}</div>);
  } else {
    const go = status === "ok" ? `${approver} said go ahead. ` : "";
    title = ready ? "Ready to share" : logged ? "Finish the details" : `Call ${first}`;
    detail = `${go}${ready ? "Call and details are done." : toConfirm ? `Confirm ${toConfirm}.` : ""}`.trim() || null;
    actions = <>{ready ? shareBtn(main) : detailsBtn(main)}{rejectBtn("Reject")}</>;
    moreItems.push(
      <div key="r" className="flex flex-wrap gap-2">
        {ready ? detailsBtn(plain) : shareBtn(plain)}
        {!isReviewer && status !== "ok" && askBtn(`Ask ${reviewer?.name}`, plain)}
        {early && <button type="button" disabled={off} onClick={onShortlist} className={plain}>Shortlist</button>}
      </div>
    );
    if (ready) moreItems.push(callRow);
  }
  // Calling is the next step, so the call buttons are in view, not under More.
  const callingNow = !inShortlist && !canDecide && !owed && !ready && (status === null || status === "ok") && !(roleNeedsOk && !isReviewer && status !== "ok") && !(notAFit && !logged && status !== "ok");

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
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
          {callingNow && callRow}
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
          {!canDecide && !inShortlist && status === "check" && (
            <div className="space-y-2">
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="What did you find?" className={`w-full text-[14px] ${field}`} />
              <button type="button" disabled={off || !text.trim()} onClick={() => void review("answer")} className={main}>Send back to {approver}</button>
            </div>
          )}
        </>
      )}

      {said && <p role="status" className={`text-[13px] font-medium ${said.ok ? "text-emerald-700" : "text-rose-600"}`}>{said.text}</p>}

      {(moreItems.length > 0 || thread.length > 0) && (
        <div className="flex gap-4 text-[13px] font-medium text-slate-500">
          {moreItems.length > 0 && <button type="button" aria-expanded={more} onClick={() => setMore((v) => !v)} className="hover:text-slate-800 dark:hover:text-slate-200">{more ? "Less" : "More"}</button>}
          {thread.length > 0 && <button type="button" aria-expanded={history} onClick={() => setHistory((v) => !v)} className="hover:text-slate-800 dark:hover:text-slate-200">{history ? "Hide history" : `History (${thread.length})`}</button>}
        </div>
      )}
      {more && <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">{moreItems.map((m, i) => <div key={i}>{m}</div>)}</div>}
      {history && (
        <ul className="space-y-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
          {thread.map((e, i) => (
            <li key={i} className="text-[13px] leading-snug text-slate-700 dark:text-slate-300">
              <span className="font-semibold">{e.name?.split(" ")[0] ?? "Someone"}</span> {OK_SAYS[e.action]}{e.note && <>: {e.note}</>}
              <span className="text-slate-400"> · {new Date(e.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
            </li>
          ))}
        </ul>
      )}
      <ClaimBar candidateId={candidateId} mandateId={mandateId} name={name} info={claim} isAdmin={isAdmin} />
    </div>
  );
}
