"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, Trash2, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { MandateSummary } from "./mandates-grid";
import PauseMandateButton from "./pause-mandate-button";

const CATEGORY_LABEL: Record<string, string> = { b2b_sales: "B2B Sales", b2c_sales: "B2C Sales", non_sales: "Non-Sales" };
const STATUS_WORD: Record<string, string> = { draft: "Draft", open: "Open", on_hold: "On hold", closed: "Closed", filled: "Filled" };
const STATUS_OPTIONS = ["draft", "open", "on_hold", "closed", "filled"];
const STEP = 15;

// The Roles list as a quiet feed: one role per row, a hairline between them, nothing boxed. Hover shows the actions.
export default function RolesFeed({ mandates }: { mandates: MandateSummary[] }) {
  const router = useRouter();
  const supabase = createClient();
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(STEP);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [statusOpen, setStatusOpen] = useState(false);
  const [chosen, setChosen] = useState("");

  useEffect(() => {
    setShown(STEP);
    setSelected(new Set());
  }, [mandates]);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? mandates.filter((m) => `${m.role_title} ${m.client_name} ${m.city ?? ""}`.toLowerCase().includes(s)) : mandates;
  }, [mandates, q]);

  function toggle(id: string) {
    setSelected((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  async function bulkDelete() {
    if (selected.size === 0) return;
    if (!window.confirm(`Delete ${selected.size} role${selected.size === 1 ? "" : "s"}? This removes all candidate links, shortlist links, and assignments for each. This cannot be undone.`)) return;
    setBusy(true);
    const { error } = await supabase.from("mandates").delete().in("id", Array.from(selected));
    setBusy(false);
    if (error) return setNote(`Delete failed: ${error.message}`);
    setNote(`Deleted ${selected.size}.`);
    setSelected(new Set());
    router.refresh();
  }

  async function bulkStatus() {
    if (selected.size === 0 || !chosen) return;
    setBusy(true);
    const { error } = await supabase.from("mandates").update({ status: chosen }).in("id", Array.from(selected));
    setBusy(false);
    setStatusOpen(false);
    if (error) return setNote(`Status update failed: ${error.message}`);
    setNote(`Set ${selected.size} to "${chosen.replace("_", " ")}".`);
    setSelected(new Set());
    setChosen("");
    router.refresh();
  }

  return (
    <div>
      <div className="border-b border-slate-200/80 px-4 py-2.5 dark:border-slate-800">
        <label className="flex items-center gap-2.5 rounded-full bg-slate-100 px-4 py-2 text-slate-500 focus-within:bg-white focus-within:ring-1 focus-within:ring-teal-500 dark:bg-slate-800 dark:focus-within:bg-slate-900">
          <Search className="h-4 w-4 shrink-0" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search roles or clients" className="w-full bg-transparent text-[15px] text-slate-900 outline-none placeholder:text-slate-500 dark:text-slate-100" />
        </label>
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 border-b border-teal-100 bg-teal-50/70 px-4 py-2.5 dark:border-teal-900 dark:bg-teal-950/30">
          <p className="text-[14px] font-semibold text-teal-800 dark:text-teal-200">{selected.size} selected</p>
          <button onClick={() => setStatusOpen(true)} disabled={busy} className="rounded-full px-3 py-1 text-[14px] font-medium text-teal-800 hover:bg-teal-100 dark:text-teal-200 dark:hover:bg-teal-900/40">Set status</button>
          <button onClick={bulkDelete} disabled={busy} className="flex items-center gap-1 rounded-full px-3 py-1 text-[14px] font-medium text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/30">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />} Delete
          </button>
          <button onClick={() => { setSelected(new Set()); setNote(null); }} className="ml-auto text-[14px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-100">Clear</button>
        </div>
      )}
      {note && <p className="border-b border-slate-100 px-4 py-2 text-[14px] text-slate-500 dark:border-slate-800">{note}</p>}

      {statusOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setStatusOpen(false)}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-[16px] font-semibold text-slate-900 dark:text-slate-100">Set status for {selected.size} role{selected.size === 1 ? "" : "s"}</h3>
            <select value={chosen} onChange={(e) => setChosen(e.target.value)} className="mb-3 mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-[15px] dark:border-slate-700 dark:bg-slate-900">
              <option value="">Select a status...</option>
              {STATUS_OPTIONS.map((s) => (<option key={s} value={s}>{STATUS_WORD[s]}</option>))}
            </select>
            <div className="flex gap-2">
              <button onClick={() => setStatusOpen(false)} className="flex-1 rounded-full border border-slate-200 py-2 text-[15px] font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300">Cancel</button>
              <button onClick={bulkStatus} disabled={!chosen || busy} className="flex-1 rounded-full bg-teal-600 py-2 text-[15px] font-semibold text-white hover:bg-teal-500 disabled:opacity-50">{busy ? "Updating..." : "Apply"}</button>
            </div>
          </div>
        </div>
      )}

      <ul>
        {rows.slice(0, shown).map((m) => {
          const meta = [m.client_name, m.city, m.category ? CATEGORY_LABEL[m.category] ?? m.category : null].filter(Boolean).join(" · ");
          const stats: { label: string; value: string; muted: boolean }[] = [
            { label: "Pipeline", value: String(m.linked), muted: m.linked === 0 },
            { label: "Sent", value: String(m.submitted), muted: m.submitted === 0 },
            ...(m.headcount > 1 ? [{ label: "Filled", value: `${m.placed}/${m.headcount}`, muted: m.placed === 0 }] : []),
            ...(m.status === "open" || m.status === "draft" ? [{ label: m.status === "draft" ? "Age" : "Open", value: `${m.daysOpen}d`, muted: false }] : []),
          ];
          const initial = (m.client_name || "?").trim().charAt(0).toUpperCase();
          const isSel = selected.has(m.id);
          return (
            <li key={m.id} className={`group relative flex gap-3 border-b border-slate-200/80 px-4 py-3 transition-colors hover:bg-slate-50/80 dark:border-slate-800 dark:hover:bg-slate-800/40 ${isSel ? "bg-teal-50/60 dark:bg-teal-950/20" : ""}`}>
              <div className="relative z-10 flex w-10 shrink-0 flex-col items-center gap-2">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-teal-50 text-[16px] font-semibold text-teal-800 dark:bg-teal-950/50 dark:text-teal-200">{initial}</span>
                <input type="checkbox" checked={isSel} onChange={() => toggle(m.id)} aria-label={`Select ${m.role_title}`} className={`h-4 w-4 rounded accent-teal-600 ${isSel ? "" : "opacity-0 focus:opacity-100 group-hover:opacity-100"}`} />
              </div>
              <div className="min-w-0 flex-1 lg:grid lg:grid-cols-[minmax(0,1.3fr)_minmax(0,0.9fr)_minmax(0,1.5fr)] lg:items-center lg:gap-8">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link href={`/mandates/${m.id}`} className="block truncate text-[17px] font-bold leading-snug text-slate-900 after:absolute after:inset-0 dark:text-slate-100">{m.role_title}</Link>
                    <p className="mt-0.5 truncate text-[15px] text-slate-500 dark:text-slate-400">{meta}</p>
                  </div>
                  <div className={`relative z-10 shrink-0 lg:hidden ${m.status === "on_hold" ? "" : "opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100"}`}>
                    <PauseMandateButton mandateId={m.id} status={m.status} roleTitle={m.role_title} />
                  </div>
                </div>
                <div className="mt-2 lg:mt-0">
                  <dl className="flex gap-5 tabular-nums">
                    {stats.map((x) => (
                      <div key={x.label} className="min-w-[2.75rem]">
                        <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">{x.label}</dt>
                        <dd className={`text-[17px] font-semibold leading-tight ${x.muted ? "text-slate-300 dark:text-slate-600" : "text-slate-900 dark:text-slate-100"}`}>{x.value}</dd>
                      </div>
                    ))}
                  </dl>
                  {(m.applied48 > 0 || m.status !== "open") && (
                    <p className="mt-1.5 flex flex-wrap items-center gap-2">
                      {m.applied48 > 0 && (
                        <Link href={`/mandates/${m.id}?stage=applied48`} className="relative z-10 inline-flex items-center rounded-full bg-teal-600 px-2.5 py-0.5 text-[13px] font-semibold text-white hover:bg-teal-700" title="Show the people who applied in the last 48 hours">
                          {m.applied48} applied in 48h
                        </Link>
                      )}
                      {m.status !== "open" && <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-medium ${m.status === "on_hold" ? "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"}`}>{STATUS_WORD[m.status] ?? m.status}{m.is_archived ? ", archived" : ""}</span>}
                    </p>
                  )}
                </div>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    {(m.signals.length > 0 || m.staffNames.length === 0) && (
                      <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[14px] text-slate-500 dark:text-slate-400 lg:mt-0">
                        {m.signals.map((s) => (
                          <span key={s.label} className={`${s.tone === "danger" ? "text-rose-700 dark:text-rose-300" : "text-amber-700 dark:text-amber-300"}`}>{s.label}</span>
                        ))}
                        {m.staffNames.length === 0 && <span className="text-amber-700 dark:text-amber-300">No recruiter yet</span>}
                      </p>
                    )}
                    {m.staffNames.length > 0 && <p className="mt-1 text-[13px] text-slate-400">{m.staffNames.join(", ")}</p>}
                  </div>
                  <div className={`relative z-10 hidden shrink-0 lg:block ${m.status === "on_hold" ? "" : "opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100"}`}>
                    <PauseMandateButton mandateId={m.id} status={m.status} roleTitle={m.role_title} />
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {rows.length === 0 && <p className="px-4 py-12 text-center text-[15px] text-slate-500">{q ? "No role matches that search." : "No roles in this view yet."}</p>}
      {rows.length > shown && (
        <button onClick={() => setShown((n) => n + STEP)} className="w-full px-4 py-4 text-left text-[15px] font-medium text-teal-700 hover:bg-slate-50 dark:text-teal-300 dark:hover:bg-slate-800/40">Show {Math.min(STEP, rows.length - shown)} more of {rows.length - shown} left</button>
      )}
    </div>
  );
}
