"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { OK_SAYS, okCls, turnText, type OkEntry, type OkStatus, type Reviewer } from "@/lib/needs-ok";

const base = "inline-flex min-h-9 items-center justify-center rounded-lg px-3 py-1.5 text-[14px] font-semibold disabled:opacity-60";
const main = `${base} bg-teal-600 text-white hover:bg-teal-700`;
const plain = `${base} bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-600`;
const field = "rounded-lg border border-slate-300 px-2 py-1.5 dark:border-slate-600 dark:bg-slate-900";

export type OkChange = { ok_status: OkStatus; ok_thread: OkEntry[]; ok_reviewer: string | null; ok_asked_by: string | null };

// One person on one role: whose turn it is, what was said, and the next thing to press.
export default function OkPanel({
  linkId, status, thread, reviewerId, askedById, names, roleNeedsOk, shared, isReviewer, canDecide, choices, recruiters, defaultChoice, onNo, onChange,
}: {
  linkId: string;
  status: OkStatus | null;
  thread: OkEntry[];
  reviewerId: string | null;
  askedById: string | null;
  names: Record<string, string>;
  roleNeedsOk: boolean;
  shared: boolean;
  isReviewer: boolean;
  canDecide: boolean;
  choices: Reviewer[];
  recruiters: Reviewer[];
  defaultChoice: string | null;
  onNo: () => void;
  onChange: (next: OkChange) => void;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [writing, setWriting] = useState<null | "check" | "ask">(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [sendTo, setSendTo] = useState<string | null>(null);
  const reviewer = choices.find((c) => c.id === (picked ?? defaultChoice)) ?? choices[0];
  const recruiter = recruiters.find((c) => c.id === (sendTo ?? askedById)) ?? recruiters[0];
  const approver = names[reviewerId ?? ""] ?? reviewer?.name ?? "your admin";
  const toName = recruiter?.name ?? "the recruiter";

  async function send(action: "ask" | "ok" | "check" | "answer") {
    setBusy(true);
    setError(null);
    const other = action === "ask" ? reviewer?.id : action === "answer" ? null : recruiter?.id;
    const { data, error: err } = await createClient().rpc("link_ok", { p_link: linkId, p_action: action, p_note: text.trim() || null, p_reviewer: other ?? null });
    setBusy(false);
    if (err) return setError(err.message);
    setText("");
    setWriting(null);
    onChange(data as OkChange);
    router.refresh();
  }

  const decide = canDecide && !shared && status !== "no";
  const answering = !canDecide && !shared && status === "check";
  const canAsk = !isReviewer && !!reviewer && !shared && status !== "waiting" && status !== "check" && status !== "no";
  if (!thread.length && !decide && !canAsk) return null;
  const box = (placeholder: string) => (
    <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} autoFocus={writing !== null} placeholder={placeholder} className={`w-full text-[14px] ${field}`} />
  );
  const says = shared ? null
    : status === "waiting" ? (canDecide ? "Your decision is needed. Sharing is locked until then." : `With ${approver} for review. Sharing is locked until then.`)
      : status === "check" ? (canDecide ? `With ${names[askedById ?? ""] ?? "the recruiter"} to check. Sharing is locked.` : `${approver} wants something checked first.`)
        : status === "ok" ? "Call them and share with the client."
          : status === "no" ? "Not to be shared with the client."
            : decide ? "Send this profile on, without waiting to be asked."
              : roleNeedsOk ? `This role needs ${approver}'s OK before sharing.` : "Not sure about this one?";

  return (
    <div className="space-y-2.5 rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
      <div className="flex flex-wrap items-center gap-2">
        {status && !shared && <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${okCls[status]}`}>{turnText({ ok_status: status, ok_reviewer: reviewerId, ok_asked_by: askedById }, names)}</span>}
        {says && <p className="text-[13px] text-slate-500">{says}</p>}
      </div>

      {thread.length > 0 && (
        <ul className="space-y-1.5">
          {thread.map((e, i) => (
            <li key={i} className="text-[14px] leading-snug text-slate-800 dark:text-slate-200">
              <span className="font-semibold">{e.name?.split(" ")[0] ?? "Someone"}</span> <span className="text-slate-500">{OK_SAYS[e.action]}</span>
              {e.note && <>: {e.note}</>}
              <span className="text-[12px] text-slate-400"> · {new Date(e.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
            </li>
          ))}
        </ul>
      )}

      {decide && (
        <div className="space-y-2">
          {recruiters.length > 1 && (
            <label className="flex items-center gap-2 text-[14px] text-slate-700 dark:text-slate-300">
              Send to
              <select value={recruiter?.id} onChange={(e) => setSendTo(e.target.value)} className={field}>
                {recruiters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          )}
          {writing === "check"
            ? box("What should be checked? For example: confirm revenue quota and last year's achievement")
            : status !== "ok" && box(`Note for ${toName} (optional with Go ahead)`)}
          <div className="flex flex-wrap gap-2">
            {writing === "check" ? (
              <>
                <button type="button" disabled={busy || !text.trim()} onClick={() => void send("check")} className={main}>Send to {toName}</button>
                <button type="button" onClick={() => setWriting(null)} className={plain}>Cancel</button>
              </>
            ) : (
              <>
                {status !== "ok" && <button type="button" disabled={busy || !recruiter} onClick={() => void send("ok")} className={main}>Go ahead</button>}
                <button type="button" disabled={busy || !recruiter} onClick={() => setWriting("check")} className={plain}>Check and come back</button>
                <button type="button" disabled={busy} onClick={onNo} className={`${base} bg-white text-rose-700 ring-1 ring-rose-300 hover:bg-rose-50 dark:bg-slate-900 dark:ring-rose-800`}>No</button>
              </>
            )}
          </div>
        </div>
      )}

      {answering && (
        <div className="space-y-2">
          {box("What did you find?")}
          <button type="button" disabled={busy || !text.trim()} onClick={() => void send("answer")} className={main}>Send back to {approver}</button>
        </div>
      )}

      {canAsk && (writing === "ask" ? (
        <div className="space-y-2">
          {choices.length > 1 && (
            <label className="flex items-center gap-2 text-[14px] text-slate-700 dark:text-slate-300">
              Ask
              <select value={reviewer?.id} onChange={(e) => setPicked(e.target.value)} className={field}>
                {choices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          )}
          {box("Your question (optional)")}
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void send("ask")} className={main}>Send to {reviewer?.name}</button>
            <button type="button" onClick={() => setWriting(null)} className={plain}>Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setWriting("ask")} className={plain}>{choices.length > 1 ? "Ask for review" : `Ask ${reviewer?.name}`}</button>
      ))}

      {error && <p role="alert" className="text-[13px] font-medium text-rose-600">{error.replace(/^NEEDS_OK:\s*/, "")}</p>}
    </div>
  );
}
