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
// One column template for the header and every row, so the numbers line up from role to role.
const STAT_COLS = "flex flex-wrap gap-x-6 gap-y-2 @4xl:grid @4xl:gap-x-0 @4xl:grid-cols-[4.5rem_3.25rem_3.75rem_3.5rem_5.5rem]";
const GRID = "grid @4xl:grid-cols-[minmax(0,1.5fr)_20.5rem_minmax(0,1fr)] @4xl:gap-x-5";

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
    <div className="@container">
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

      {rows.length > 0 && (
        <div className={`${GRID} hidden border-b border-slate-200/80 py-2 pl-[4.25rem] pr-4 text-xs font-medium uppercase tracking-wide text-slate-400 dark:border-slate-800 @4xl:grid`}>
          <span>Role</span>
          <span className={`grid ${STAT_COLS}`}>
            <span>Pipeline</span>
            <span>Sent</span>
            <span>Filled</span>
            <span>Open</span>
            <span>Applied 48h</span>
          </span>
          <span>Needs attention</span>
        </div>
      )}

      <ul>
        {rows.slice(0, shown).map((m) => {
          const meta = [m.client_name, m.city, m.category ? CATEGORY_LABEL[m.category] ?? m.category : null].filter(Boolean).join(" · ");
          const isOpenish = m.status === "open" || m.status === "draft";
          const stale = m.status === "open" && m.daysOpen >= 45;
          const stats: { label: string; value: string; muted: boolean; warn?: boolean }[] = [
            { label: "Pipeline", value: String(m.linked), muted: m.linked === 0 },
            { label: "Sent", value: String(m.submitted), muted: m.submitted === 0 },
            { label: "Filled", value: `${m.placed}/${m.headcount}`, muted: m.placed === 0 },
            { label: m.status === "draft" ? "Age" : "Open", value: isOpenish ? `${m.daysOpen}d` : "\u2013", muted: !isOpenish, warn: stale },
          ];
          const initial = (m.client_name || "?").trim().charAt(0).toUpperCase();
          const isSel = selected.has(m.id);
          const flags = [...m.signals.map((x) => ({ label: x.label, danger: x.tone === "danger" })), ...(m.staffNames.length === 0 ? [{ label: "No recruiter yet", danger: false }] : [])];
          return (
            <li key={m.id} className={`group relative flex gap-3 border-b border-slate-200/80 px-4 py-3 transition-colors hover:bg-slate-50/80 dark:border-slate-800 dark:hover:bg-slate-800/40 ${isSel ? "bg-teal-50/60 dark:bg-teal-950/20" : ""}`}>
              <div className="relative z-10 h-10 w-10 shrink-0">
                <span className={`flex h-10 w-10 items-center justify-center rounded-full bg-teal-50 text-[16px] font-semibold text-teal-800 transition-opacity dark:bg-teal-950/50 dark:text-teal-200 ${isSel ? "opacity-0" : "group-hover:opacity-0"}`}>{initial}</span>
                <input type="checkbox" checked={isSel} onChange={() => toggle(m.id)} aria-label={`Select ${m.role_title}`} className={`absolute inset-0 m-auto h-5 w-5 cursor-pointer rounded accent-teal-600 ${isSel ? "" : "opacity-0 focus:opacity-100 group-hover:opacity-100"}`} />
              </div>
              <div className={`${GRID} min-w-0 flex-1 gap-y-2.5 @4xl:items-center`}>
                <div className="flex items-start justify-between gap-3 @4xl:block">
                  <div className="min-w-0">
                    <div className="flex min-w-0 items-center gap-2">
                      <Link href={`/mandates/${m.id}`} className="truncate text-[17px] font-bold leading-snug text-slate-900 after:absolute after:inset-0 dark:text-slate-100">{m.role_title}</Link>
                      {m.status !== "open" && (
                        <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[13px] font-medium ${m.status === "on_hold" ? "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"}`}>{STATUS_WORD[m.status] ?? m.status}{m.is_archived ? ", archived" : ""}</span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[15px] text-slate-500 dark:text-slate-400">{meta}</p>
                  </div>
                  <div className={`relative z-10 shrink-0 @4xl:hidden ${m.status === "on_hold" ? "" : "opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100"}`}>
                    <PauseMandateButton mandateId={m.id} status={m.status} roleTitle={m.role_title} />
                  </div>
                </div>

                <dl className={`${STAT_COLS} tabular-nums`}>
                  {stats.map((x) => (
                    <div key={x.label}>
                      <dt className="text-xs font-medium uppercase tracking-wide text-slate-400 @4xl:hidden">{x.label}</dt>
                      <dd className={`text-[17px] font-semibold leading-tight ${x.warn ? "text-amber-700 dark:text-amber-300" : x.muted ? "text-slate-300 dark:text-slate-600" : "text-slate-900 dark:text-slate-100"}`}>{x.value}</dd>
                    </div>
                  ))}
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-slate-400 @4xl:hidden">Applied 48h</dt>
                    <dd className="leading-tight">
                      {m.applied48 > 0 ? (
                        <Link href={`/mandates/${m.id}?stage=applied48`} className="relative z-10 inline-flex items-center rounded-full bg-teal-600 px-2.5 py-0.5 text-[14px] font-semibold text-white hover:bg-teal-700" title={`${m.applied48} applied in the last 48 hours. Click to see them.`}>+{m.applied48}</Link>
                      ) : (
                        <span className="text-[17px] font-semibold text-slate-300 dark:text-slate-600">{"\u2013"}</span>
                      )}
                    </dd>
                  </div>
                </dl>

                <div className="min-w-0">
                  {flags.length > 0 && (
                    <p className="flex flex-wrap gap-1.5">
                      {flags.map((f) => (
                        <span key={f.label} className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[13px] font-medium ${f.danger ? "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300" : "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${f.danger ? "bg-rose-500" : "bg-amber-500"}`} aria-hidden />
                          {f.label}
                        </span>
                      ))}
                    </p>
                  )}
                  {m.staffNames.length > 0 && <p className={`truncate text-[13px] text-slate-400 ${flags.length > 0 ? "mt-1.5" : ""}`}>{m.staffNames.join(", ")}</p>}
                </div>

                <div className={`absolute right-0 top-1/2 z-10 hidden -translate-y-1/2 py-2 pl-10 pr-4 @4xl:block ${m.status === "on_hold" ? "" : "bg-gradient-to-l from-slate-50 from-70% to-transparent opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 dark:from-slate-800"}`}>
                  <PauseMandateButton mandateId={m.id} status={m.status} roleTitle={m.role_title} />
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
