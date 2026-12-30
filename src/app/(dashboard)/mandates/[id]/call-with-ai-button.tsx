"use client";

import { useState } from "react";
import { Bot, Loader2 } from "lucide-react";

type Msg = { type: "ok" | "wait" | "error"; text: string };

/** One click: the AI recruiter phones this person about this role. It places the call at once when calling hours, budget and the voice connection allow, and otherwise queues it. */
export default function CallWithAiButton({ candidateId, mandateId, hasPhone = true, className = "", round = false }: { candidateId: string; mandateId: string; hasPhone?: boolean; className?: string; round?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg | null>(null);

  // Someone who did not apply gets a short first check, so a click on them asks first. Applicants go straight through.
  const [confirm, setConfirm] = useState<{ inPipeline: boolean } | null>(null);

  async function post(dryRun: boolean) {
    const r = await fetch("/api/voice/call-now", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ candidateId, mandateId, ...(dryRun ? { dryRun: true } : {}) }) });
    const j = (await r.json().catch(() => null)) as { error?: string; state?: string; message?: string; willCall?: number; sourced?: number; notInPipeline?: number } | null;
    return { ok: r.ok, j };
  }

  async function go(confirmed = false) {
    setBusy(true);
    setMsg(null);
    try {
      if (!confirmed) {
        const check = await post(true);
        if (!check.ok) {
          setMsg({ type: "error", text: check.j?.error ?? "That didn't work." });
          setBusy(false);
          return;
        }
        if ((check.j?.sourced ?? 0) > 0) {
          setConfirm({ inPipeline: (check.j?.notInPipeline ?? 0) === 0 });
          setBusy(false);
          return;
        }
      }
      setConfirm(null);
      const { ok, j } = await post(false);
      if (!ok) setMsg({ type: "error", text: j?.error ?? "That didn't work." });
      else setMsg({ type: j?.state === "calling" ? "ok" : "wait", text: j?.message ?? "Done." });
    } catch {
      setMsg({ type: "error", text: "Couldn't reach the server." });
    }
    setBusy(false);
  }

  return (
    <span className={`inline-flex flex-col items-start gap-1 ${className}`}>
      <button
        type="button"
        onClick={() => go(false)}
        disabled={busy || !hasPhone}
        title={hasPhone ? "The AI recruiter phones them about this role, asks the questions for this kind of role, and saves what they say to the profile." : "No phone number on the profile."}
        className={round ? "inline-flex h-10 items-center gap-2 rounded-full bg-violet-100 px-4 text-[14px] font-semibold text-violet-900 shadow-sm ring-1 ring-violet-200 transition hover:bg-violet-200 disabled:opacity-60 dark:bg-violet-950 dark:text-violet-200 dark:ring-violet-800" : "inline-flex h-8 items-center gap-1.5 rounded-lg border border-teal-600 bg-white px-3 text-[13px] font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-60 dark:bg-slate-900"}
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bot className="h-3.5 w-3.5" />} {round ? "AI recruiter" : "Call with AI recruiter"}
      </button>
      {confirm && (
        <span role="alertdialog" className="max-w-[22rem] rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[13px] text-amber-900">
          They did not apply for this role. {confirm.inPipeline ? "" : "Calling adds them to this role's pipeline. "}The agent opens with where we found their profile and asks if they are open to talk at all. It ends politely if they are not, and does not name the company until they say yes.
          <span className="mt-2 flex gap-2">
            <button type="button" onClick={() => go(true)} disabled={busy} className="inline-flex h-7 items-center rounded-md bg-teal-700 px-3 text-[12px] font-semibold text-white hover:bg-teal-600 disabled:opacity-60">Call</button>
            <button type="button" onClick={() => setConfirm(null)} className="inline-flex h-7 items-center rounded-md border border-amber-300 px-3 text-[12px] font-medium">Cancel</button>
          </span>
        </span>
      )}
      {msg && (
        <span role={msg.type === "error" ? "alert" : "status"} className={`text-[13px] ${msg.type === "error" ? "text-rose-700" : msg.type === "ok" ? "text-teal-800" : "text-slate-600"}`}>
          {msg.text}
        </span>
      )}
    </span>
  );
}
