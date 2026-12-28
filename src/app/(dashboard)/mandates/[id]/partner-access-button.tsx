"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Handshake, Loader2, Lock, X } from "lucide-react";
import PartnerApplicationsList from "./partner-applications-list";
import {
  COMMISSION_OPTIONS, DEFAULT_COMMISSION, DEFAULT_GUARANTEE, GUARANTEE_OPTIONS, VISIBILITY_LABEL,
  type PartnerApplicationRow, type Visibility,
} from "@/lib/partner-network";

type Partner = { id: string; full_name: string | null; email: string };
type Loaded = {
  mandate: { status: string; partner_visibility: Visibility; partner_commission_pct: number | null; partner_guarantee_days: number | null; partner_apply_deadline: string | null; partner_max_submissions: number | null };
  partners: Partner[];
  invitedIds: string[];
  applications: PartnerApplicationRow[];
  locked: boolean;
};

const input = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-[14px] text-slate-800 disabled:bg-slate-50 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";

// Opens a role to recruitment partners, or keeps it internal. Admin only. The commission and guarantee are fixed once a
// partner has applied, so what a partner saw when they applied is what they are paid on.
export default function PartnerAccessButton({ mandateId, label = "Open for partners" }: { mandateId: string; label?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Loaded | null>(null);
  const [visibility, setVisibility] = useState<Visibility>("internal");
  const [commission, setCommission] = useState<number>(DEFAULT_COMMISSION);
  const [guarantee, setGuarantee] = useState<number>(DEFAULT_GUARANTEE);
  const [deadline, setDeadline] = useState("");
  const [max, setMax] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  async function load() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/mandates/${mandateId}/partner-access`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "Couldn't load partner settings.");
      const d = j as Loaded;
      setData(d);
      setVisibility(d.mandate.partner_visibility);
      setCommission(d.mandate.partner_commission_pct ?? DEFAULT_COMMISSION);
      setGuarantee(d.mandate.partner_guarantee_days ?? DEFAULT_GUARANTEE);
      setDeadline(d.mandate.partner_apply_deadline ?? "");
      setMax(d.mandate.partner_max_submissions ? String(d.mandate.partner_max_submissions) : "");
      setPicked(d.invitedIds);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load partner settings.");
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setSaving(true);
    setError(null);
    setSaved(null);
    try {
      const res = await fetch(`/api/mandates/${mandateId}/partner-access`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visibility, commission: visibility === "internal" ? null : commission, guarantee: visibility === "internal" ? null : guarantee, deadline: deadline || null, max: max ? Number(max) : null, partnerIds: picked }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "Couldn't save.");
      setSaved(visibility === "internal" ? "Kept internal. Partners can no longer see this role." : j.notified ? `Saved. ${j.notified} partner${j.notified === 1 ? "" : "s"} told.` : "Saved.");
      await load();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setSaving(false);
    }
  }

  const pending = (data?.applications ?? []).filter((a) => a.status === "applied");
  const decided = (data?.applications ?? []).filter((a) => a.status !== "applied");
  const termsLocked = !!data?.locked && data.mandate.partner_visibility !== "internal";
  const noPartners = data && data.partners.length === 0;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          if (!busy) void load();
        }}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-[13px] font-medium px-3 py-1.5 transition-colors"
      >
        <Handshake className="w-3.5 h-3.5" /> {label}
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 sm:p-6" onClick={() => setOpen(false)}>
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-ros-lg bg-white p-5 shadow-ros-md dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
            <div className="mb-1 flex items-center gap-2">
              <h2 className="text-[17px] font-semibold text-slate-900 dark:text-slate-100">Open this role to recruitment partners</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="ml-auto p-1 text-slate-400 hover:text-slate-700"><X className="h-4 w-4" /></button>
            </div>
            <p className="mb-3 text-[13px] text-slate-500">Partners never see the client&apos;s name. They apply with their profile and why they are the right fit, and you approve who works on it.</p>

            <div className="min-h-0 space-y-5 overflow-y-auto pr-1">
              {busy && !data ? (
                <p className="flex items-center gap-2 py-8 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>
              ) : !data ? (
                error && <p className="text-sm text-red-600">{error}</p>
              ) : (
                <>
                  <section className="space-y-3">
                    <label className="block text-[13px] font-medium text-slate-600 dark:text-slate-300">
                      Who can see this role
                      <select value={visibility} onChange={(e) => setVisibility(e.target.value as Visibility)} className={`${input} mt-1`}>
                        {(Object.keys(VISIBILITY_LABEL) as Visibility[]).map((v) => <option key={v} value={v}>{VISIBILITY_LABEL[v]}</option>)}
                      </select>
                    </label>
                    {data.mandate.status !== "open" && visibility !== "internal" && (
                      <p className="text-[13px] text-amber-700 dark:text-amber-400">This role is not open yet. Partners see it only once it is open.</p>
                    )}

                    {visibility !== "internal" && (
                      <>
                        <div className="grid grid-cols-2 gap-3">
                          <label className="block text-[13px] font-medium text-slate-600 dark:text-slate-300">
                            Partner commission (of annual CTC)
                            <select value={commission} disabled={termsLocked} onChange={(e) => setCommission(Number(e.target.value))} className={`${input} mt-1`}>
                              {(COMMISSION_OPTIONS.includes(commission as never) ? COMMISSION_OPTIONS : [...COMMISSION_OPTIONS, commission]).map((c) => <option key={c} value={c}>{Number(c).toFixed(2)}%</option>)}
                            </select>
                          </label>
                          <label className="block text-[13px] font-medium text-slate-600 dark:text-slate-300">
                            Guarantee period
                            <select value={guarantee} disabled={termsLocked} onChange={(e) => setGuarantee(Number(e.target.value))} className={`${input} mt-1`}>
                              {(GUARANTEE_OPTIONS.includes(guarantee as never) ? GUARANTEE_OPTIONS : [...GUARANTEE_OPTIONS, guarantee]).map((g) => <option key={g} value={g}>{g} days</option>)}
                            </select>
                          </label>
                        </div>
                        {termsLocked && (
                          <p className="flex items-center gap-1.5 text-[13px] text-slate-500"><Lock className="h-3.5 w-3.5" /> Commission and guarantee are fixed now that partners have applied. They stay as the partners saw them.</p>
                        )}
                        <div className="grid grid-cols-2 gap-3">
                          <label className="block text-[13px] font-medium text-slate-600 dark:text-slate-300">
                            Apply by (optional)
                            <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className={`${input} mt-1`} />
                          </label>
                          <label className="block text-[13px] font-medium text-slate-600 dark:text-slate-300">
                            Most candidates partners can send, in total (optional)
                            <input type="number" min={1} value={max} onChange={(e) => setMax(e.target.value)} placeholder="No limit" className={`${input} mt-1`} />
                          </label>
                        </div>
                      </>
                    )}

                    {visibility === "selected" && (
                      <fieldset className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                        <legend className="px-1 text-[13px] font-medium text-slate-600 dark:text-slate-300">Which partners</legend>
                        {noPartners ? (
                          <p className="text-[13px] text-slate-500">No approved partners yet. Approve one on the Vendors page first.</p>
                        ) : (
                          <ul className="max-h-40 space-y-1.5 overflow-y-auto">
                            {data.partners.map((p) => (
                              <li key={p.id}>
                                <label className="flex items-center gap-2 text-[14px] text-slate-800 dark:text-slate-100">
                                  <input type="checkbox" checked={picked.includes(p.id)} onChange={(e) => setPicked((cur) => (e.target.checked ? [...cur, p.id] : cur.filter((x) => x !== p.id)))} />
                                  {p.full_name ?? p.email} <span className="text-xs text-slate-500">{p.full_name ? p.email : ""}</span>
                                </label>
                              </li>
                            ))}
                          </ul>
                        )}
                      </fieldset>
                    )}
                    {visibility === "all" && noPartners && <p className="text-[13px] text-slate-500">There are no approved partners yet. They will see it once approved.</p>}

                    <div className="flex items-center gap-3">
                      <button type="button" onClick={save} disabled={saving} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-[14px] font-semibold text-white hover:bg-teal-700 disabled:opacity-50">
                        {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save
                      </button>
                      {saved && <span className="text-[13px] text-emerald-700 dark:text-emerald-400">{saved}</span>}
                      {error && <span className="text-[13px] text-red-600">{error}</span>}
                    </div>
                  </section>

                  <section>
                    <h3 className="mb-2 text-[14px] font-semibold text-slate-900 dark:text-slate-100">Applications ({pending.length} waiting)</h3>
                    <PartnerApplicationsList rows={pending} empty="Nobody has applied yet." />
                    {decided.length > 0 && (
                      <details className="mt-3">
                        <summary className="cursor-pointer text-[13px] font-medium text-slate-600 dark:text-slate-300">Decided ({decided.length})</summary>
                        <div className="mt-2"><PartnerApplicationsList rows={decided} /></div>
                      </details>
                    )}
                  </section>
                </>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
