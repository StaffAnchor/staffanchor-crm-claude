"use client";

import { useEffect, useState } from "react";
import { Loader2, Wallet } from "lucide-react";

type S = { connected: boolean; webhookSecretSet: boolean; isAdmin: boolean; enabled: boolean; dailyBudget: number; available: number; spentToday: number; spentTotal: number; waiting: number; callbacks: number; profileConnected: boolean; paidAiFrom: string | null };

/** The automatic-calling switch and the daily budget: what is left today, what is waiting, and the callbacks already booked. */
export function VoiceBudget() {
  const [s, setS] = useState<S | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    fetch("/api/voice/status", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive && j) setS(j as S); })
      .catch(() => {});
    return () => { alive = false; };
  }, [tick]);

  async function save(body: { enabled?: boolean; dailyBudget?: number; paidAi?: boolean }) {
    setBusy(true);
    setErr(null);
    const r = await fetch("/api/voice/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) setErr(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? "That didn't work.");
    setTick((t) => t + 1);
    setBusy(false);
  }

  if (!s) return null;
  const ready = s.connected && s.webhookSecretSet;
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center gap-3">
        <Wallet className="h-4 w-4 text-slate-500" />
        <h3 className="text-[16px] font-semibold text-slate-900 dark:text-slate-100">Automatic calling</h3>
        <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-medium ${s.enabled && ready ? "bg-teal-50 text-teal-800" : "bg-slate-100 text-slate-700"}`}>{s.enabled ? (ready ? "On" : "On, but not connected") : "Off"}</span>
        {s.isAdmin && (
          <button type="button" disabled={busy} onClick={() => save({ enabled: !s.enabled })} className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-[13px] font-semibold disabled:opacity-60">
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} {s.enabled ? "Switch off" : "Switch on"}
          </button>
        )}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-[14px] sm:grid-cols-4">
        <div><dt className="text-[12px] uppercase tracking-wide text-slate-500">Left to spend</dt><dd className="text-[18px] font-semibold tabular-nums text-slate-900 dark:text-slate-100">₹{s.available}</dd></div>
        <div><dt className="text-[12px] uppercase tracking-wide text-slate-500">Spent today</dt><dd className="text-[18px] font-semibold tabular-nums text-slate-900 dark:text-slate-100">₹{s.spentToday}</dd></div>
        <div><dt className="text-[12px] uppercase tracking-wide text-slate-500">Waiting to be called</dt><dd className="text-[18px] font-semibold tabular-nums text-slate-900 dark:text-slate-100">{s.waiting}</dd></div>
        <div><dt className="text-[12px] uppercase tracking-wide text-slate-500">Callbacks booked</dt><dd className="text-[18px] font-semibold tabular-nums text-slate-900 dark:text-slate-100">{s.callbacks}</dd></div>
      </dl>
      <p className="mt-3 text-[13px] text-slate-500">
        ₹{s.dailyBudget} is added each day and whatever is not spent carries over. Calls go out 11am to 7:30pm India time, Monday to Saturday. Someone who asks to be called at a set time is booked in and called then.
        {!ready && " Not connected yet: the voice provider details or the webhook secret are missing, so nothing is placed."}
      </p>
      {s.isAdmin && (
        <label className="mt-2 flex items-center gap-2 text-[13px] text-slate-600 dark:text-slate-300">
          Daily budget ₹
          <input type="number" min={0} max={50000} step={50} defaultValue={s.dailyBudget} onBlur={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v !== s.dailyBudget) void save({ dailyBudget: v }); }} className="h-8 w-24 rounded-lg border border-slate-300 px-2 text-[14px] tabular-nums dark:border-slate-700 dark:bg-slate-800" />
        </label>
      )}
      <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-3">
          <h4 className="text-[14px] font-semibold text-slate-900 dark:text-slate-100">₹199 AI Recruiter calls</h4>
          <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-medium ${s.paidAiFrom && s.profileConnected ? "bg-teal-50 text-teal-800" : "bg-slate-100 text-slate-700"}`}>{s.paidAiFrom ? (s.profileConnected ? "AI recruiter calls them" : "On, but the profile agent is not connected") : "Your team calls them"}</span>
          {s.isAdmin && (
            <button type="button" disabled={busy} onClick={() => save({ paidAi: !s.paidAiFrom })} className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-[13px] font-semibold disabled:opacity-60">
              {s.paidAiFrom ? "Go back to my team" : "Let the AI recruiter take them"}
            </button>
          )}
        </div>
        <p className="mt-1 text-[13px] text-slate-500">
          {s.paidAiFrom ? `From ${new Date(s.paidAiFrom).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}, anyone who pays for the call is queued for an AI call, ahead of everything else.` : "People who pay ₹199 stay with your team until you switch this on."}
          {" "}Anyone who paid before the switch keeps the human call they were promised.
        </p>
      </div>
      {err && <p className="mt-2 text-[13px] text-rose-700" role="alert">{err}</p>}
    </section>
  );
}
