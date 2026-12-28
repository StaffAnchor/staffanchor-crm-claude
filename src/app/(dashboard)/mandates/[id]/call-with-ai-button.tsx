"use client";

import { useState } from "react";
import { Bot, Loader2 } from "lucide-react";

type Msg = { type: "ok" | "wait" | "error"; text: string };

/** One click: the AI recruiter phones this person about this role. It places the call at once when calling hours, budget and the voice connection allow, and otherwise queues it. */
export default function CallWithAiButton({ candidateId, mandateId, hasPhone = true, className = "" }: { candidateId: string; mandateId: string; hasPhone?: boolean; className?: string }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg | null>(null);

  async function go() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/voice/call-now", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ candidateId, mandateId }) });
      const j = (await r.json().catch(() => null)) as { error?: string; state?: string; message?: string } | null;
      if (!r.ok) setMsg({ type: "error", text: j?.error ?? "That didn't work." });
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
        onClick={go}
        disabled={busy || !hasPhone}
        title={hasPhone ? "The AI recruiter phones them about this role, asks the questions for this kind of role, and saves what they say to the profile." : "No phone number on the profile."}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-teal-600 bg-white px-3 text-[13px] font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-60 dark:bg-slate-900"
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bot className="h-3.5 w-3.5" />} Call with AI recruiter
      </button>
      {msg && (
        <span role={msg.type === "error" ? "alert" : "status"} className={`text-[13px] ${msg.type === "error" ? "text-rose-700" : msg.type === "ok" ? "text-teal-800" : "text-slate-600"}`}>
          {msg.text}
        </span>
      )}
    </span>
  );
}
