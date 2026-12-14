"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Phone } from "lucide-react";
import type { ClaimInfo } from "@/lib/claims";
import type { PaidCall } from "@/lib/paid-calls";
import { ClaimBar } from "./claim-bar";

// Everything a recruiter does after speaking to (or trying) someone, in one place. A green tick means it is already done;
// the filled button is the next thing to do.
const base = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[14px] font-semibold disabled:opacity-60";
const plain = `${base} bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-600`;
const main = `${base} bg-teal-600 text-white hover:bg-teal-700`;
const done = `${base} bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:ring-emerald-900`;
const DAY = 86_400_000;

// 10 am India time on the chosen day.
function callBackAt(days: number): string {
  const ist = new Date(Date.now() + 5.5 * 3_600_000 + days * DAY);
  ist.setUTCHours(10, 0, 0, 0);
  return new Date(ist.getTime() - 5.5 * 3_600_000).toISOString();
}

export default function CandidateActions({
  candidateId, mandateId, name, phone, stage, inShortlist, logged, detailsDone, itemsLeft, notAFit, paid, claim, isAdmin, busy,
  onShortlist, onDetails, onShare, onReject,
}: {
  candidateId: string;
  mandateId: string;
  name: string;
  phone: string | null;
  stage: string;
  inShortlist: boolean;
  logged: boolean;
  detailsDone: boolean;
  itemsLeft: number;
  notAFit: boolean;
  paid?: PaidCall;
  claim?: ClaimInfo;
  isAdmin: boolean;
  busy: boolean;
  onShortlist: () => void;
  onDetails: () => void;
  onShare: () => void;
  onReject: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<null | "later" | "paid">(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);

  async function logCall(body: Record<string, unknown>, saved: string) {
    setSaving(true);
    setSaid(null);
    const res = await fetch("/api/calls/log", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ candidateId, ...body }) });
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    setSaving(false);
    if (!res.ok) return setSaid({ ok: false, text: d.error ?? "That did not save. Try again." });
    setSaid({ ok: true, text: saved });
    setOpen(null);
    setNote("");
    router.refresh();
  }

  const early = stage === "sourced" || stage === "screened";
  const ready = logged && detailsDone;
  const owed = !!paid && paid.state !== "called";
  const next = owed ? "paid" : notAFit && !logged ? null : !ready ? "details" : !inShortlist ? "share" : null;
  const tick = <Check className="h-4 w-4" />;
  const off = busy || saving;

  return (
    <div className="space-y-2.5 rounded-2xl border border-slate-200 p-3 dark:border-slate-700">
      <ClaimBar candidateId={candidateId} mandateId={mandateId} name={name} info={claim} isAdmin={isAdmin} />

      <div className="flex flex-wrap items-center gap-2">
        <span className="w-24 shrink-0 text-[13px] text-slate-500">The call</span>
        {phone ? <a href={`tel:${phone}`} className={plain}><Phone className="h-4 w-4" /> {phone}</a> : <span className="text-[14px] text-slate-400">No phone</span>}
        <button type="button" disabled={off} onClick={() => void logCall({ outcome: "no_answer" }, "Saved: no answer.")} className={plain}>No answer</button>
        <button type="button" disabled={off} aria-expanded={open === "later"} onClick={() => setOpen(open === "later" ? null : "later")} className={plain}>Call back later</button>
        {paid && (owed
          ? <button type="button" disabled={off} aria-expanded={open === "paid"} onClick={() => setOpen(open === "paid" ? null : "paid")} className={next === "paid" ? main : plain}>Paid call done</button>
          : <span className={done}>{tick} Paid call done</span>)}
      </div>

      {open === "later" && (
        <div className="flex flex-wrap items-center gap-2 pl-0 sm:pl-[104px]">
          <span className="text-[13px] text-slate-500">When?</span>
          {([["Tomorrow", 1], ["In 2 days", 2], ["Next week", 7]] as const).map(([label, days]) => (
            <button key={label} type="button" disabled={off} onClick={() => void logCall({ outcome: "call_later", callBackAt: callBackAt(days) }, `Saved: call back ${label.toLowerCase()}, 10 am.`)} className={plain}>{label}</button>
          ))}
        </div>
      )}
      {open === "paid" && (
        <div className="space-y-2 sm:pl-[104px]">
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} autoFocus placeholder="What did you discuss? A line or two." className="w-full rounded-lg border border-slate-300 p-2 text-[14px] dark:border-slate-600 dark:bg-slate-900" />
          <div className="flex items-center gap-2">
            <button type="button" disabled={off || note.trim().length < 30} onClick={() => void logCall({ outcome: "reached", note: note.trim() }, "Saved: paid call done.")} className={main}>Save</button>
            {note.trim().length < 30 && <span className="text-[13px] text-slate-400">{30 - note.trim().length} more characters</span>}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span className="w-24 shrink-0 text-[13px] text-slate-500">Decide</span>
        {early && !inShortlist
          ? <button type="button" disabled={off} onClick={onShortlist} className={plain}>Shortlist internally</button>
          : <span className={done}>{tick} {stage === "shortlisted" && !inShortlist ? "Shortlisted internally" : `Stage: ${stage.replace(/_/g, " ")}`}</span>}
        <button type="button" onClick={onDetails} className={ready ? done : next === "details" ? main : plain}>
          {ready ? <>{tick} Call &amp; details done</> : <>Call &amp; details{itemsLeft > 0 ? ` · ${itemsLeft} left` : ""}</>}
        </button>
        {inShortlist
          ? <span className={done}>{tick} With client</span>
          : <button type="button" disabled={off} onClick={onShare} className={next === "share" ? main : plain}>Share with client</button>}
        <button type="button" disabled={off} onClick={onReject} className={`${base} bg-white text-rose-700 ring-1 ring-rose-300 hover:bg-rose-50 dark:bg-slate-900 dark:ring-rose-800`}>Reject</button>
      </div>

      {said && <p role="status" className={`text-[13px] font-medium ${said.ok ? "text-emerald-700" : "text-rose-600"}`}>{said.text}</p>}
    </div>
  );
}
