"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Circle, FileText, Loader2, Mail } from "lucide-react";
import PayoutReview from "./payout-review";
import { COMMISSION_OPTIONS, DEFAULT_COMMISSION, DEFAULT_GUARANTEE, GUARANTEE_OPTIONS } from "@/lib/partner-network";

export type PayoutRow = { agency_id: string; status: "submitted" | "verified"; change_pending: boolean; legal_name: string; account_last4: string; updated_at: string };

export type OverviewRow = {
  agency_id: string;
  agency_name: string;
  contact_name: string | null;
  contact_email: string | null;
  agency_status: string;
  commission_percentage: number | null;
  signed_up_people: number;
  agreement_id: string | null;
  agreement_status: "sent" | "accepted" | null;
  agreement_sent_at: string | null;
  agreement_accepted_at: string | null;
  agreement_accepted_name: string | null;
};

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

function Step({ done, label, detail }: { done: boolean; label: string; detail?: string }) {
  return (
    <li className="flex items-center gap-1.5 text-[13px]">
      {done ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Circle className="h-3.5 w-3.5 text-slate-300" />}
      <span className={done ? "font-medium text-slate-800 dark:text-slate-200" : "text-slate-400"}>{label}</span>
      {detail && <span className="text-slate-400">· {detail}</span>}
    </li>
  );
}

// Each partner, where they are in getting started, and the one thing you do next.
export default function OnboardingBoard({ rows, payout = {} }: { rows: OverviewRow[]; payout?: Record<string, PayoutRow> }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [commission, setCommission] = useState<number>(DEFAULT_COMMISSION);
  const [guarantee, setGuarantee] = useState<number>(DEFAULT_GUARANTEE);
  const [notice, setNotice] = useState<Record<string, string>>({});

  async function call(key: string, url: string, body?: object) {
    setBusy(key);
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const j = await res.json().catch(() => ({}));
    setBusy(null);
    return { ok: res.ok, j };
  }

  async function sendAgreement(r: OverviewRow) {
    const { ok, j } = await call(r.agency_id, "/api/partners/agreements", { action: "send", agencyId: r.agency_id, commission, guarantee });
    setNotice((n) => ({ ...n, [r.agency_id]: ok ? (j.emailSent ? "Agreement sent by email." : "Agreement saved, but the email could not be sent. Ask them to open Partner agreement in their portal.") : (j.error ?? "Couldn't send.") }));
    if (ok) { setOpenId(null); router.refresh(); }
  }
  async function withdraw(r: OverviewRow) {
    if (!r.agreement_id) return;
    const { ok, j } = await call(r.agency_id, "/api/partners/agreements", { action: "withdraw", id: r.agreement_id });
    setNotice((n) => ({ ...n, [r.agency_id]: ok ? "Agreement taken back." : (j.error ?? "Couldn't withdraw.") }));
    if (ok) router.refresh();
  }
  async function resendInvite(r: OverviewRow) {
    const { ok, j } = await call(r.agency_id, `/api/partners/agencies/${r.agency_id}/resend-invite`);
    setNotice((n) => ({ ...n, [r.agency_id]: ok ? (j.emailSent ? "New sign-up link emailed." : `Email not sent. Link: ${j.signupUrl}`) : (j.error ?? "Couldn't resend.") }));
  }

  if (rows.length === 0) return <p className="py-6 text-[14px] text-slate-500">No partners yet. Approve a join request or invite one under Partners.</p>;

  return (
    <ul className="space-y-3">
      {rows.map((r) => {
        const signedUp = r.agency_status === "active" || r.signed_up_people > 0;
        const accepted = r.agreement_status === "accepted";
        const waiting = r.agreement_status === "sent";
        const working = busy === r.agency_id;
        const pay = payout[r.agency_id];
        return (
          <li key={r.agency_id} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">{r.agency_name}</p>
                <p className="text-[13px] text-slate-500">{[r.contact_name, r.contact_email].filter(Boolean).join(" · ")}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!signedUp && (
                  <button type="button" disabled={working} onClick={() => resendInvite(r)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200">
                    <Mail className="h-3.5 w-3.5" /> Email sign-up link again
                  </button>
                )}
                {!r.agreement_status && (
                  <button type="button" onClick={() => { setOpenId(openId === r.agency_id ? null : r.agency_id); setCommission(r.commission_percentage ?? DEFAULT_COMMISSION); setGuarantee(DEFAULT_GUARANTEE); }} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-1.5 text-[13px] font-semibold text-white hover:bg-teal-700">
                    <FileText className="h-3.5 w-3.5" /> Send agreement
                  </button>
                )}
                {waiting && (
                  <>
                    <button type="button" disabled={working} onClick={() => { setOpenId(r.agency_id); setCommission(r.commission_percentage ?? DEFAULT_COMMISSION); }} className="rounded-lg border border-slate-300 px-3 py-1.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200">Send again</button>
                    <button type="button" disabled={working} onClick={() => withdraw(r)} className="text-[13px] font-medium text-slate-500 hover:text-slate-800">Take back</button>
                  </>
                )}
                {pay && <PayoutReview agencyId={r.agency_id} agencyName={r.agency_name} status={pay.status} changePending={pay.change_pending} />}
                {r.agreement_id && (
                  <Link href={`/partners/agreement/${r.agreement_id}`} target="_blank" className="text-[13px] font-medium text-teal-700 hover:underline dark:text-teal-300">View agreement</Link>
                )}
                {r.agreement_id && accepted && (
                  <a href={`/api/vendor/agreement/${r.agreement_id}/signed?download=1`} className="text-[13px] font-medium text-teal-700 hover:underline dark:text-teal-300">Signed copy</a>
                )}
              </div>
            </div>

            <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5">
              <Step done label="Approved" />
              <Step done={signedUp} label="Signed up" />
              <Step done={accepted} label={waiting ? "Agreement sent" : "Agreement accepted"} detail={accepted && r.agreement_accepted_at ? `${r.agreement_accepted_name}, ${day(r.agreement_accepted_at)}` : waiting && r.agreement_sent_at ? `sent ${day(r.agreement_sent_at)}, waiting` : undefined} />
              <Step done={!!pay && pay.status === "verified" && !pay.change_pending} label={pay ? (pay.change_pending ? "Payout change waiting" : pay.status === "verified" ? "Payout details verified" : "Payout details to verify") : "Payout details"} detail={pay ? `account ending ${pay.account_last4}` : "not added yet"} />
              <Step done={signedUp && accepted} label="Ready to work" />
            </ul>

            {openId === r.agency_id && (
              <div className="mt-3 flex flex-wrap items-end gap-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
                <label className="text-[13px] font-medium text-slate-600 dark:text-slate-300">
                  Commission
                  <select value={commission} onChange={(e) => setCommission(Number(e.target.value))} className="mt-1 block rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[14px] dark:border-slate-700 dark:bg-slate-950">
                    {(COMMISSION_OPTIONS.includes(commission as never) ? COMMISSION_OPTIONS : [...COMMISSION_OPTIONS, commission]).map((c) => <option key={c} value={c}>{Number(c).toFixed(2)}% of annual CTC</option>)}
                  </select>
                </label>
                <label className="text-[13px] font-medium text-slate-600 dark:text-slate-300">
                  Guarantee
                  <select value={guarantee} onChange={(e) => setGuarantee(Number(e.target.value))} className="mt-1 block rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[14px] dark:border-slate-700 dark:bg-slate-950">
                    {GUARANTEE_OPTIONS.map((g) => <option key={g} value={g}>{g} days</option>)}
                  </select>
                </label>
                <button type="button" disabled={working} onClick={() => sendAgreement(r)} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-[14px] font-semibold text-white hover:bg-teal-700 disabled:opacity-50">
                  {working && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Email it to {r.contact_name?.split(/\s+/)[0] ?? "them"}
                </button>
                <button type="button" onClick={() => setOpenId(null)} className="text-[13px] font-medium text-slate-500 hover:text-slate-800">Cancel</button>
              </div>
            )}
            {notice[r.agency_id] && <p className="mt-2 text-[13px] text-slate-600 dark:text-slate-300">{notice[r.agency_id]}</p>}
          </li>
        );
      })}
    </ul>
  );
}
