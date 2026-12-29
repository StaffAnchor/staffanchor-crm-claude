"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ACTION_LABEL, CHASE_LABEL, type ChaseKind, type ScreenAction } from "@/lib/agents/labels";
import type { ChaseItem } from "@/lib/agents/chaser";
import type { AiCallItem, AiGroupKey } from "@/lib/agents/ai-calls";

export type Screening = {
  id: string;
  link_id: string;
  mandate_id: string;
  verdict: string | null;
  action: ScreenAction;
  headline: string;
  strengths: string[];
  gaps: string[];
  questions: string[];
  by_ai: boolean;
  created_at: string;
  candidates: { full_name: string | null; current_job_title: string | null; current_employer: string | null; total_experience_years: number | null } | null;
  mandates: { role_title: string | null; status: string | null } | null;
};

const ACTION_CLS: Record<ScreenAction, string> = {
  call_now: "bg-teal-100 text-teal-900 dark:bg-teal-950/50 dark:text-teal-200",
  call_probe: "bg-sky-100 text-sky-900 dark:bg-sky-950/50 dark:text-sky-200",
  call_unknown: "bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200",
  suggest_pass: "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200",
};

const AI_GROUPS: { key: AiGroupKey; title: string; hint: string; dot: string }[] = [
  { key: "call", title: "Call now", hint: "The AI recruiter found a strong fit with nothing to check.", dot: "bg-emerald-500" },
  { key: "review", title: "Not sure, you decide", hint: "Qualified with points to check, or the call was unclear. Read the reason first.", dot: "bg-amber-500" },
  { key: "wait", title: "Wait", hint: "A callback is booked, the agent will retry, or the phone number needs checking.", dot: "bg-slate-400" },
  { key: "skip", title: "Do not call", hint: "Not looking for a change, missed the must-haves, or asked not to be called.", dot: "bg-rose-400" },
];
const KIND_ORDER: ChaseKind[] = ["callback_due", "missed_call", "no_call_yet", "client_feedback"];
const post = (url: string, body?: unknown) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) }).then(async (r) => ({ ok: r.ok, json: (await r.json().catch(() => ({}))) as Record<string, unknown> }));

export default function AgentsView({ screenings, chase, snoozed, aiCalls, aiHidden, loadError }: { screenings: Screening[]; chase: ChaseItem[]; snoozed: number; aiCalls: AiCallItem[]; aiHidden: number; loadError: boolean }) {
  const router = useRouter();
  const [tab, setTab] = useState<"screener" | "chaser" | "after">("screener");
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ key: string; callId: string; text: string; route: string } | null>(null);

  const run = async () => {
    setBusy("run");
    setNote(null);
    const r = await post("/api/agents/run");
    setBusy(null);
    if (!r.ok) return setNote(typeof r.json.error === "string" ? r.json.error : "That did not work. Try again.");
    const written = Number(r.json.written ?? 0);
    setNote(written ? `Read ${written} new applicant${written === 1 ? "" : "s"}.` : "No new applicants to read right now.");
    router.refresh();
  };
  const decide = async (id: string, status: "done" | "dismissed") => {
    setBusy(id);
    await post("/api/agents/screening", { id, status });
    setBusy(null);
    router.refresh();
  };
  const snooze = async (key: string) => {
    setBusy(key);
    await post("/api/agents/snooze", { key, days: 2 });
    setBusy(null);
    router.refresh();
  };
  const preview = async (item: ChaseItem) => {
    if (!item.callId) return;
    setBusy(item.key);
    setNote(null);
    const r = await post("/api/whatsapp/missed-call", { callId: item.callId, preview: true });
    setBusy(null);
    const p = r.json.preview as { text?: string; route?: string } | undefined;
    if (!r.ok || !p?.text) return setNote(typeof r.json.error === "string" ? r.json.error : "This message can't be sent right now.");
    setDraft({ key: item.key, callId: item.callId, text: p.text, route: p.route ?? "template" });
  };
  const send = async () => {
    if (!draft) return;
    setBusy(draft.key);
    const r = await post("/api/whatsapp/missed-call", { callId: draft.callId });
    setBusy(null);
    if (r.ok && r.json.ok !== false) {
      setDraft(null);
      setNote("Sent on WhatsApp.");
      router.refresh();
    } else setNote(typeof r.json.error === "string" ? r.json.error : "It did not go through.");
  };

  const pill = "rounded-full px-2.5 py-0.5 text-[12px] font-semibold";
  const btn = "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[13px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800";

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-5 py-6">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight text-slate-900 dark:text-slate-100">Agents</h1>
        <p className="mt-1 text-[14px] text-slate-500">Helpers that read and remember, so you can do the talking. They never contact anyone by themselves.</p>
      </div>

      <div className="flex gap-2 border-b border-slate-200 dark:border-slate-700" role="tablist">
        {([["screener", "Screener", screenings.length], ["after", "After AI calls", aiCalls.filter((a) => a.group === "call" || a.group === "review").length], ["chaser", "Chaser", chase.length]] as const).map(([id, label, n]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`-mb-px border-b-2 px-3 py-2 text-[15px] font-semibold ${tab === id ? "border-teal-600 text-teal-800 dark:text-teal-300" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
            {label} <span className="font-normal text-slate-400">{n}</span>
          </button>
        ))}
      </div>

      {note && <p className="rounded-lg bg-teal-50 px-3 py-2 text-[14px] text-teal-900 dark:bg-teal-950/40 dark:text-teal-200">{note}</p>}
      {loadError && <p className="rounded-lg bg-rose-50 px-3 py-2 text-[14px] text-rose-700">Couldn&apos;t load the screening briefs. Reload to try again.</p>}

      {tab === "screener" && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-xl text-[14px] text-slate-600 dark:text-slate-400">Every morning it reads people who applied to an open role and have not been called yet, and writes a short brief: how they fit, what is missing, and what to ask.</p>
            <button onClick={run} disabled={busy === "run"} className="rounded-lg bg-teal-700 px-4 py-2 text-[14px] font-semibold text-white hover:bg-teal-800 disabled:opacity-60">{busy === "run" ? "Reading…" : "Read new applicants now"}</button>
          </div>
          {screenings.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-300 px-4 py-8 text-center text-[14px] text-slate-500 dark:border-slate-700">Nobody is waiting for a brief. New applicants appear here after the morning read, or press the button.</p>
          ) : (
            <ul className="space-y-3">
              {screenings.map((s) => (
                <li key={s.id} className="rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-[16px] font-semibold text-slate-900 dark:text-slate-100">{s.candidates?.full_name ?? "Candidate"}</p>
                      <p className="text-[13px] text-slate-500">{[s.candidates?.current_job_title, s.candidates?.current_employer, s.candidates?.total_experience_years != null ? `${s.candidates.total_experience_years} yrs` : null].filter(Boolean).join(" · ")}</p>
                      <p className="text-[13px] text-slate-500">For {s.mandates?.role_title ?? "a role"}</p>
                    </div>
                    <span className={`${pill} ${ACTION_CLS[s.action]}`}>{ACTION_LABEL[s.action]}</span>
                  </div>
                  <p className="mt-2 text-[14px] text-slate-800 dark:text-slate-200">{s.headline}</p>
                  {(s.strengths.length > 0 || s.gaps.length > 0) && (
                    <div className="mt-2 grid gap-x-6 gap-y-1 text-[13px] sm:grid-cols-2">
                      <ul className="space-y-0.5 text-slate-700 dark:text-slate-300">{s.strengths.map((x) => <li key={x}>+ {x}</li>)}</ul>
                      <ul className="space-y-0.5 text-slate-700 dark:text-slate-300">{s.gaps.map((x) => <li key={x}>– {x}</li>)}</ul>
                    </div>
                  )}
                  {s.questions.length > 0 && (
                    <details className="mt-2 text-[13px]">
                      <summary className="cursor-pointer font-semibold text-slate-700 dark:text-slate-300">Ask on the call</summary>
                      <ol className="mt-1 list-decimal space-y-1 pl-5 text-slate-700 dark:text-slate-300">{s.questions.map((q) => <li key={q}>{q}</li>)}</ol>
                    </details>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Link href={`/mandates/${s.mandate_id}?person=${s.link_id}`} className="rounded-lg bg-teal-700 px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-teal-800">Open profile</Link>
                    <button className={btn} disabled={busy === s.id} onClick={() => decide(s.id, "done")}>Done</button>
                    <button className={btn} disabled={busy === s.id} onClick={() => decide(s.id, "dismissed")}>Not useful</button>
                    <span className="ml-auto text-[12px] text-slate-400">{s.by_ai ? "Written with AI" : "From the fit check"}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === "after" && (
        <section className="space-y-6">
          <p className="max-w-xl text-[14px] text-slate-600 dark:text-slate-400">Everyone the AI recruiter has called in an open role in the last 30 days, and what to do about each person. The verdict is the agent&apos;s read of a short call, so glance at the reason before you drop anyone. Snooze hides an item for 2 days.</p>
          {aiCalls.length === 0 && <p className="rounded-2xl border border-dashed border-slate-300 px-4 py-8 text-center text-[14px] text-slate-500 dark:border-slate-700">No AI calls have been read yet.{aiHidden ? ` ${aiHidden} snoozed.` : ""} Results appear here once the agent has called someone.</p>}
          {AI_GROUPS.map((g) => {
            const rows = aiCalls.filter((a) => a.group === g.key);
            if (!rows.length) return null;
            return (
              <div key={g.key}>
                <h2 className="mb-0.5 flex items-center gap-2 text-[14px] font-semibold text-slate-700 dark:text-slate-300"><span className={`h-2 w-2 rounded-full ${g.dot}`} />{g.title} <span className="font-normal text-slate-400">{rows.length}</span></h2>
                <p className="mb-2 text-[12px] text-slate-500">{g.hint}</p>
                <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
                  {rows.map((a) => (
                    <li key={a.key} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                      <div className="min-w-0">
                        <p className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">{a.who}{a.role ? <span className="ml-2 text-[13px] font-normal text-slate-500">{a.role}</span> : null}</p>
                        <p className="text-[13px] text-slate-700 dark:text-slate-300">{a.headline}</p>
                        {a.why.length > 0 && <p className="text-[13px] text-slate-500">{a.why.join(" · ")}</p>}
                        <p className="text-[12px] text-slate-400">{a.days === 0 ? "Today" : `${a.days} ${a.days === 1 ? "day" : "days"} ago`}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Link href={a.href} className={btn}>Open</Link>
                        <button className={btn} disabled={busy === a.snoozeKey} onClick={() => snooze(a.snoozeKey)}>Snooze</button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          {aiHidden > 0 && aiCalls.length > 0 && <p className="text-[12px] text-slate-400">{aiHidden} snoozed, hidden for now.</p>}
        </section>
      )}

      {tab === "chaser" && (
        <section className="space-y-6">
          <p className="max-w-xl text-[14px] text-slate-600 dark:text-slate-400">Who went quiet, worked out fresh each time you open this page. Snooze hides an item for 2 days; it returns if it is still true.</p>
          {chase.length === 0 && <p className="rounded-2xl border border-dashed border-slate-300 px-4 py-8 text-center text-[14px] text-slate-500 dark:border-slate-700">Nobody is waiting on a chase.{snoozed ? ` ${snoozed} snoozed.` : ""}</p>}
          {KIND_ORDER.map((kind) => {
            const rows = chase.filter((c) => c.kind === kind);
            if (!rows.length) return null;
            return (
              <div key={kind}>
                <h2 className="mb-2 text-[14px] font-semibold text-slate-700 dark:text-slate-300">{CHASE_LABEL[kind]} <span className="font-normal text-slate-400">{rows.length}</span></h2>
                <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
                  {rows.map((c) => (
                    <li key={c.key} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                      <div className="min-w-0">
                        <p className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">{c.who}</p>
                        <p className="text-[13px] text-slate-500">{[c.role, c.text].filter(Boolean).join(" · ")}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        {c.callId && <button className="rounded-lg bg-teal-700 px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50" disabled={busy === c.key} onClick={() => preview(c)}>Message on WhatsApp</button>}
                        <Link href={c.href} className={btn}>Open</Link>
                        <button className={btn} disabled={busy === c.key} onClick={() => snooze(c.key)}>Snooze</button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          {snoozed > 0 && chase.length > 0 && <p className="text-[12px] text-slate-400">{snoozed} snoozed, hidden for now.</p>}
        </section>
      )}

      {draft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl dark:bg-slate-900">
            <h3 className="text-[16px] font-semibold text-slate-900 dark:text-slate-100">Send this on WhatsApp?</h3>
            <p className="mt-3 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-[14px] text-slate-800 dark:bg-slate-800 dark:text-slate-200">{draft.text}</p>
            <p className="mt-2 text-[12px] text-slate-500">{draft.route === "free" ? "Goes as a normal message: their chat is open." : "Goes as the approved missed-call message."}</p>
            <div className="mt-4 flex justify-end gap-2">
              <button className={btn} onClick={() => setDraft(null)}>Cancel</button>
              <button className="rounded-lg bg-teal-700 px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-teal-800 disabled:opacity-60" disabled={busy === draft.key} onClick={send}>{busy === draft.key ? "Sending…" : "Send"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
