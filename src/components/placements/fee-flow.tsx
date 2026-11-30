"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import InvoicePreviewModal from "@/app/(dashboard)/analytics/billing/invoice-preview-modal";
import InvoiceEmailModal from "@/app/(dashboard)/analytics/billing/invoice-email-modal";
import FeeRowActions from "@/components/placements/fee-row-actions";
import { nextFeeStep, type FeeState, type FeeStep } from "@/lib/placements/fee-next";
import { PAYABLE_DAYS, addDays } from "@/lib/placements/fee-timing";
import { expectedDates } from "@/lib/revenue-dates";
import { taxInvoiceFrom } from "@/lib/placements/tax-wait";

// One fee, one next step: proforma, payment, tax invoice. Nothing is emailed until "Send" is pressed in the email box.

type Kind = "proforma" | "final";

const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
const primary = "inline-flex h-9 items-center rounded-lg bg-teal-700 px-3.5 text-[13px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50";
const secondary = "inline-flex h-9 items-center rounded-lg border border-slate-300 px-3 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800";
const quiet = "text-[12px] font-medium text-slate-500 hover:text-teal-700 hover:underline";

export default function FeeFlow({
  fee,
  linkId,
  candidate,
  client,
  joinedOn,
  hasClientLink,
}: {
  fee: FeeState;
  linkId: string;
  candidate: string;
  client: string;
  joinedOn: string | null;
  hasClientLink: boolean;
}) {
  const router = useRouter();
  const [preview, setPreview] = useState<Kind | null>(null);
  const [email, setEmail] = useState<{ kind: Kind; reminder?: boolean } | null>(null);
  const [paying, setPaying] = useState(false);
  const [paidOn, setPaidOn] = useState(today());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const step: FeeStep = nextFeeStep(fee);
  const paid = !!fee.paidAt;
  const taxFrom = step === "make_tax" ? taxInvoiceFrom(fee.paidMarkedAt, fee.paidAt) : null;

  async function markPaid() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/placements/fee", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "mark_received", feeId: fee.id, date: paidOn }) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok || !j.ok) return setError(j.error ?? "That did not save.");
    setPaying(false);
    router.refresh();
  }

  async function download(kind: Kind) {
    setError(null);
    const res = await fetch(`/api/admin/tranches/${fee.id}/invoice-url?kind=${kind}`);
    const j = await res.json().catch(() => ({}));
    if (!j.ok || !j.url) return setError(j.error ?? "Couldn't open the invoice.");
    window.location.assign(j.url);
  }

  // The three stages, so the position is visible without reading.
  const stages = [
    { label: "Proforma", done: !!(fee.proformaEmailedAt || (fee.status === "proforma_sent" && !fee.proformaFile) || paid || fee.taxNo), skipped: !fee.proformaNo && !!(paid || fee.taxNo) && fee.status !== "pending" },
    { label: "Paid", done: paid, skipped: false },
    { label: "Tax invoice", done: !!fee.taxNo && (!!fee.taxEmailedAt || !fee.taxFile), skipped: false },
  ];

  const dates = expectedDates({ joinedOn, milestoneOn: fee.dueDate, invoicedOn: fee.proformaSentAt?.slice(0, 10) ?? null });
  const billLate = !dates.milestone && !!dates.billOn && today() > dates.billOn;
  const payBy = fee.proformaSentAt ? addDays(fee.proformaSentAt, PAYABLE_DAYS) : null;
  const overdueDays = !paid && payBy && today() > payBy ? Math.round((Date.parse(today()) - Date.parse(payBy)) / 86_400_000) : 0;

  const note =
    step === "make_proforma" ? (!dates.billOn ? "Not billed yet" : dates.milestone ? `Bill on or after ${day(dates.billOn)}` : billLate ? `Should have been billed by ${day(dates.billOn)}` : `Bill by ${day(dates.billOn)}`)
    : step === "send_proforma" ? `${fee.proformaNo} is ready, not sent to the client`
    : step === "await_payment" ? [fee.taxNo ?? fee.proformaNo ?? "Billed", fee.proformaEmailedAt ? `sent ${day(fee.proformaEmailedAt)}` : null, overdueDays ? `payment ${overdueDays} day${overdueDays === 1 ? "" : "s"} late` : payBy ? `due ${day(payBy)}` : null, fee.reminderCount ? `${fee.reminderCount} reminder${fee.reminderCount === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ")
    : step === "make_tax" ? (taxFrom ? `Paid ${day(fee.paidAt!)}. Tax invoice from ${day(taxFrom)}. Wrong entry? Use Fix, Undo received` : `Paid ${day(fee.paidAt!)}. Tax invoice not made yet`)
    : step === "send_tax" ? `${fee.taxNo} is ready, not sent to the client`
    : `Paid ${day(fee.paidAt!)}${fee.taxEmailedAt ? ` · tax invoice sent ${day(fee.taxEmailedAt)}` : ""}`;

  const needsClient = !hasClientLink && (step === "make_proforma" || step === "make_tax");

  return (
    <div className="flex flex-col items-end gap-1.5 text-right">
      <div className="flex items-center gap-1" aria-label="Fee progress">
        {stages.map((s, i) => (
          <span key={s.label} className="flex items-center gap-1">
            {i > 0 && <span className="h-px w-3 bg-slate-300 dark:bg-slate-600" />}
            <span className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${s.done && !s.skipped ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100" : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"} ${s.skipped ? "line-through" : ""}`}>
              {s.done && !s.skipped && <Check className="h-3 w-3" />}
              {s.label}
            </span>
          </span>
        ))}
      </div>
      <p className={`text-[12px] ${overdueDays || (step === "make_proforma" && billLate) ? "font-semibold text-rose-700" : "text-slate-500 dark:text-slate-400"}`}>{note}</p>

      {paying ? (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <label className="text-[12px] text-slate-500">Money came in on</label>
          <input type="date" value={paidOn} max={today()} onChange={(e) => setPaidOn(e.target.value)} className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-[13px] dark:border-slate-600 dark:bg-slate-900" />
          <button type="button" disabled={busy || !paidOn} onClick={() => void markPaid()} className={primary}>{busy ? "Saving…" : "Confirm"}</button>
          <button type="button" disabled={busy} onClick={() => { setPaying(false); setError(null); }} className={secondary}>Cancel</button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {step === "make_proforma" && <button type="button" disabled={needsClient} onClick={() => setPreview("proforma")} className={primary}>Create proforma</button>}
          {step === "send_proforma" && <button type="button" onClick={() => setEmail({ kind: "proforma" })} className={primary}>Send proforma to client</button>}
          {step === "make_tax" && <button type="button" disabled={needsClient || !!taxFrom} title={taxFrom ? `Can be made from ${day(taxFrom)}` : undefined} onClick={() => setPreview("final")} className={primary}>Create tax invoice</button>}
          {step === "send_tax" && <button type="button" onClick={() => setEmail({ kind: "final" })} className={primary}>Send tax invoice to client</button>}
          {!paid && <button type="button" onClick={() => setPaying(true)} className={step === "await_payment" ? primary : secondary}>Mark paid</button>}
          {step === "await_payment" && !fee.taxNo && fee.proformaFile && <button type="button" onClick={() => setEmail({ kind: "proforma", reminder: true })} className={secondary}>Send reminder</button>}
        </div>
      )}
      {needsClient && <p className="text-[12px] text-amber-700">Link this role to a client to make invoices.</p>}

      <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
        {fee.proformaFile && <button type="button" onClick={() => void download("proforma")} className={quiet}>Proforma PDF</button>}
        {fee.taxFile && <button type="button" onClick={() => void download("final")} className={quiet}>Tax invoice PDF</button>}
        {fee.proformaFile && fee.proformaEmailedAt && !fee.taxNo && <button type="button" onClick={() => setEmail({ kind: "proforma" })} className={quiet}>Resend proforma</button>}
        {fee.taxFile && fee.taxEmailedAt && <button type="button" onClick={() => setEmail({ kind: "final" })} className={quiet}>Resend tax invoice</button>}
        {step === "make_proforma" && hasClientLink && <button type="button" onClick={() => setPreview("final")} className={quiet}>Skip proforma, make tax invoice</button>}
        <FeeRowActions feeId={fee.id} cls={fee.paidAt ? "received" : fee.status === "pending" ? "potential" : "billed"} linkId={linkId} candidate={candidate} client={client} joinedOn={joinedOn} compact />
      </div>
      {error && <p className="text-[12px] text-rose-700">{error}</p>}

      {preview && (
        <InvoicePreviewModal
          trancheId={fee.id}
          kind={preview}
          onClose={() => setPreview(null)}
          onGenerated={() => {
            // Straight on to the email, so a made invoice is never left sitting unsent.
            // The page is refreshed only when the email box closes: refreshing now could filter this row away and close it.
            setEmail({ kind: preview });
            setPreview(null);
          }}
        />
      )}
      {email && <InvoiceEmailModal trancheId={fee.id} kind={email.kind} reminder={email.reminder} onClose={() => { setEmail(null); router.refresh(); }} onSent={() => {}} />}
    </div>
  );
}
