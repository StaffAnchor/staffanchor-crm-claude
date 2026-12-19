"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { OK_SAYS, okChip, type OkEntry, type OkStatus, type Reviewer } from "@/lib/needs-ok";

const base = "inline-flex min-h-9 items-center justify-center rounded-lg px-3 py-1.5 text-[14px] font-semibold disabled:opacity-60";
const main = `${base} bg-teal-600 text-white hover:bg-teal-700`;
const plain = `${base} bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-600`;

// The approval for one person on one role: where it stands, what was said, and the next thing to press.
export default function OkPanel({
  linkId, status, thread, roleNeedsOk, shared, isReviewer, canDecide, approver, choices, defaultChoice, onNo, onChange,
}: {
  linkId: string;
  status: OkStatus | null;
  thread: OkEntry[];
  roleNeedsOk: boolean;
  shared: boolean;
  isReviewer: boolean;
  canDecide: boolean;
  approver: string;
  choices: Reviewer[];
  defaultChoice: string | null;
  onNo: () => void;
  onChange: (status: OkStatus, thread: OkEntry[], reviewer: string | null) => void;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [writing, setWriting] = useState<null | "check" | "ask">(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = choices.find((c) => c.id === (picked ?? defaultChoice)) ?? choices[0];

  async function send(action: "ask" | "ok" | "check" | "answer") {
    setBusy(true);
    setError(null);
    const { data, error: err } = await createClient().rpc("link_ok", { p_link: linkId, p_action: action, p_note: text.trim() || null, p_reviewer: action === "ask" ? (chosen?.id ?? null) : null });
    setBusy(false);
    if (err) return setError(err.message);
    const res = data as { ok_status: OkStatus; ok_thread: OkEntry[]; ok_reviewer: string | null };
    setText("");
    setWriting(null);
    onChange(res.ok_status, res.ok_thread, res.ok_reviewer);
    router.refresh();
  }

  const open = status === "waiting" || status === "check";
  const canAsk = !isReviewer && !!chosen && !shared && !open && status !== "ok" && status !== "no";
  if (!status && !thread.length && !canAsk) return null;
  if (shared && !thread.length) return null;
  const box = (placeholder: string) => (
    <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} autoFocus={writing !== null} placeholder={placeholder} className="w-full rounded-lg border border-slate-300 p-2 text-[14px] dark:border-slate-600 dark:bg-slate-900" />
  );

  return (
    <div className="space-y-2.5 rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
      <div className="flex flex-wrap items-center gap-2">
        {status && <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${okChip[status].cls}`}>{okChip[status].text}</span>}
        <p className="text-[13px] text-slate-500">
          {status === "waiting" ? (canDecide ? "Your decision is needed before this person can be shared." : `Waiting for ${approver}. Sharing is locked until then.`)
            : status === "check" ? (canDecide ? "Sent back to be checked. Sharing is locked." : `${approver} wants something checked first.`)
              : status === "ok" ? "Can be shared with the client."
                : status === "no" ? "Not to be shared with the client."
                  : roleNeedsOk ? `This role needs ${approver}'s OK before sharing.` : "Not sure about this one?"}
        </p>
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

      {canDecide && open && (
        <div className="space-y-2">
          {writing === "check" && box("What should be checked? For example: confirm revenue quota and last year's achievement")}
          <div className="flex flex-wrap gap-2">
            {writing === "check" ? (
              <>
                <button type="button" disabled={busy || !text.trim()} onClick={() => void send("check")} className={main}>Send back to check</button>
                <button type="button" onClick={() => setWriting(null)} className={plain}>Cancel</button>
              </>
            ) : (
              <>
                <button type="button" disabled={busy} onClick={() => void send("ok")} className={main}>OK to proceed</button>
                <button type="button" disabled={busy} onClick={() => setWriting("check")} className={plain}>Check first</button>
                <button type="button" disabled={busy} onClick={onNo} className={`${base} bg-white text-rose-700 ring-1 ring-rose-300 hover:bg-rose-50 dark:bg-slate-900 dark:ring-rose-800`}>No</button>
              </>
            )}
          </div>
        </div>
      )}

      {!canDecide && status === "check" && (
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
              <select value={chosen?.id} onChange={(e) => setPicked(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1.5 dark:border-slate-600 dark:bg-slate-900">
                {choices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          )}
          {box("Your question (optional)")}
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void send("ask")} className={main}>Send to {chosen?.name}</button>
            <button type="button" onClick={() => setWriting(null)} className={plain}>Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setWriting("ask")} className={plain}>{choices.length > 1 ? "Ask for review" : `Ask ${chosen?.name}`}</button>
      ))}

      {error && <p role="alert" className="text-[13px] font-medium text-rose-600">{error.replace(/^NEEDS_OK:\s*/, "")}</p>}
    </div>
  );
}
