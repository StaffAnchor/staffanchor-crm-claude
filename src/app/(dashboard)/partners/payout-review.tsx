"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, ShieldCheck, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Details = { entity_type: string; legal_name: string; pan: string; gstin: string | null; address: string; account_holder: string; bank_name: string; account_number: string; ifsc: string };
type Full = Details & { status: "submitted" | "verified"; verified_at: string | null; pending: Details | null; pending_at: string | null; also_used_by: string | null };

const FIELDS: [keyof Details, string][] = [
  ["legal_name", "Legal name"], ["entity_type", "Type"], ["pan", "PAN"], ["gstin", "GSTIN"], ["address", "Address"],
  ["account_holder", "Account holder"], ["bank_name", "Bank"], ["account_number", "Account number"], ["ifsc", "IFSC"],
];
const show = (k: keyof Details, v: string | null) => (v ? (k === "entity_type" ? (v === "company" ? "Company, LLP or firm" : "Individual or sole proprietor") : v) : "-");

// Opens a partner's full payout details. Opening it is recorded in the access log. Verify them against a cancelled cheque or a bank statement before paying.
export default function PayoutReview({ agencyId, agencyName, status, changePending }: { agencyId: string; agencyName: string; status: string; changePending: boolean }) {
  const router = useRouter();
  const supabase = createClient();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Full | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setOpen(true);
    setBusy(true);
    setError(null);
    const { data: d, error: err } = await supabase.rpc("admin_get_partner_payout", { p_agency_id: agencyId });
    setBusy(false);
    if (err) return setError(err.message);
    setData(d as Full | null);
  }
  async function decide(action: "verify" | "approve_change" | "reject_change") {
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.rpc("admin_decide_partner_payout", { p_agency_id: agencyId, p_action: action });
    setBusy(false);
    if (err) return setError(err.message);
    setOpen(false);
    setData(null);
    router.refresh();
  }

  const needs = status === "submitted" || changePending;
  return (
    <>
      <button type="button" onClick={load} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium ${needs ? "bg-amber-500 text-white hover:bg-amber-600" : "border border-slate-300 text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200"}`}>
        <ShieldCheck className="h-3.5 w-3.5" /> {changePending ? "Approve payout change" : status === "submitted" ? "Verify payout details" : "View payout details"}
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setOpen(false)}>
          <div className="flex max-h-[92vh] w-full max-w-xl flex-col rounded-ros-lg bg-white p-5 shadow-ros-md dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center gap-2">
              <h2 className="text-[17px] font-semibold text-slate-900 dark:text-slate-100">Payout details: {agencyName}</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="ml-auto p-1 text-slate-400 hover:text-slate-700"><X className="h-4 w-4" /></button>
            </div>
            <div className="min-h-0 space-y-4 overflow-y-auto pr-1">
              {busy && !data ? <p className="flex items-center gap-2 py-6 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p> : !data ? <p className="text-sm text-red-600">{error ?? "No details on file."}</p> : (
                <>
                  {data.also_used_by && <p className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-800 ring-1 ring-red-200"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> The same account number or PAN is also on file for: {data.also_used_by}. Check before paying.</p>}
                  <dl>
                    {FIELDS.map(([k, l]) => (
                      <div key={k} className="flex justify-between gap-4 border-b border-slate-100 py-2 text-[14px] dark:border-slate-800">
                        <dt className="text-slate-500">{l}</dt>
                        <dd className="text-right font-medium text-slate-900 dark:text-slate-100">{show(k, data[k] as string | null)}</dd>
                      </div>
                    ))}
                  </dl>
                  {data.pending && (
                    <div className="rounded-lg bg-sky-50 p-3 ring-1 ring-sky-200 dark:bg-sky-950/30">
                      <p className="mb-1 text-[13px] font-semibold text-sky-900 dark:text-sky-200">Requested change (what they want instead)</p>
                      <dl>
                        {FIELDS.filter(([k]) => (data.pending as Details)[k] !== data[k]).map(([k, l]) => (
                          <div key={k} className="flex justify-between gap-4 py-1 text-[13px]"><dt className="text-slate-500">{l}</dt><dd className="text-right font-medium text-slate-900 dark:text-slate-100">{show(k, (data.pending as Details)[k])}</dd></div>
                        ))}
                      </dl>
                    </div>
                  )}
                  {error && <p className="text-[13px] text-red-600">{error}</p>}
                  <p className="text-xs text-slate-400">Opening this was recorded in the access log. Match the account holder and PAN name to a cancelled cheque or bank statement before you verify.</p>
                </>
              )}
            </div>
            {data && (
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                {data.pending ? (
                  <>
                    <button type="button" disabled={busy} onClick={() => decide("approve_change")} className="rounded-lg bg-emerald-600 px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">Approve the change</button>
                    <button type="button" disabled={busy} onClick={() => decide("reject_change")} className="rounded-lg border border-slate-300 px-3.5 py-2 text-[13px] font-medium text-slate-700 disabled:opacity-60 dark:border-slate-600 dark:text-slate-200">Reject it</button>
                  </>
                ) : data.status === "submitted" ? (
                  <button type="button" disabled={busy} onClick={() => decide("verify")} className="rounded-lg bg-emerald-600 px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">Mark as verified</button>
                ) : <span className="text-[13px] text-emerald-700">Verified{data.verified_at ? ` on ${new Date(data.verified_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}` : ""}</span>}
                <button type="button" onClick={() => setOpen(false)} className="ml-auto text-[13px] text-slate-500 hover:text-slate-800">Close</button>
              </div>
            )}
          </div>
        </div>, document.body)}
    </>
  );
}
