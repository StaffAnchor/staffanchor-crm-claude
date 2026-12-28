"use client";

import { useMemo, useState } from "react";
import FeeFlow from "@/components/placements/fee-flow";
import type { FeeState } from "@/lib/placements/fee-next";

export type TrancheRow = {
  fee: FeeState;
  link_id: string;
  joined_on: string | null;
  id: string;
  label: string;
  split_pct: number;
  amount_lakhs: number | null;
  due_date: string | null;
  status: string;
  proforma_sent_at: string | null;
  payment_received_at: string | null;
  final_invoiced_at: string | null;
  proforma_invoice_number: string | null;
  final_invoice_number: string | null;
  proforma_emailed_at: string | null;
  proforma_emailed_to: string | null;
  final_emailed_at: string | null;
  final_emailed_to: string | null;
  proforma_reminder_count: number;
  proforma_last_reminder_at: string | null;
  role_title: string;
  client_name: string;
  has_client_link: boolean;
  candidate_name: string;
};

// Same 18% assumption the Placements page uses for its "Final Billing
// Value (incl. GST)" column -- kept as one constant so both pages always
// show the same revenue number for the same placement, per the "Billing
// and Placements should match" ask. amount_lakhs (misleadingly named --
// holds a plain rupee amount, not lakhs) is the pre-GST tranche value;
// everything shown here is now GST-inclusive to match.
const GST_RATE = 0.18;

function inr(n: number | null): string {
  if (n == null || Number.isNaN(n)) return "—";
  return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

function withGst(amount: number | null): number | null {
  return amount == null ? null : Math.round(amount * (1 + GST_RATE));
}

// Placement -> Joining (tranche auto-generated) -> Proforma Invoice ->
// Payment -> Final Invoice, per how this firm's clients actually pay --
// most require a proforma before releasing payment, with the tax invoice
// only cut once payment is confirmed. Old pending/invoiced/paid states had
// no slot for the proforma step or a "paid but final invoice not cut yet"
// state.
const STATUS_LABEL: Record<string, string> = {
  pending: "Pending",
  proforma_sent: "Proforma issued",
  payment_received: "Payment received",
  final_invoiced: "Tax Invoice issued",
  cancelled: "Cancelled",
};
export default function BillingView({ initialRows, fetchError }: { initialRows: TrancheRow[]; fetchError: string | null }) {
  const [filter, setFilter] = useState<"all" | "pending" | "proforma_sent" | "payment_received" | "final_invoiced">("all");

  const filtered = useMemo(
    () => (filter === "all" ? initialRows : initialRows.filter((r) => r.status === filter)),
    [initialRows, filter]
  );

  const totals = useMemo(() => {
    const live = initialRows.filter((r) => r.status !== "cancelled");
    const sum = (rows: TrancheRow[]) => rows.reduce((acc, r) => acc + (withGst(r.amount_lakhs) ?? 0), 0);
    return {
      total: sum(live),
      pending: sum(live.filter((r) => r.status === "pending")),
      inProgress: sum(live.filter((r) => r.status === "proforma_sent" || r.status === "payment_received")),
      invoiced: sum(live.filter((r) => r.status === "final_invoiced")),
    };
  }, [initialRows]);

  if (fetchError) return <p className="text-sm text-red-600">{fetchError}</p>;

  return (
    <div>
      <SampleEmailButton />
      <p className="text-xs text-slate-400 mb-3">
        Amounts below include 18% GST, matching the Final Billing Value shown on Placements.
      </p>
      <div className="grid grid-cols-4 gap-3 mb-4">
        {[
          { label: "Total (incl. GST)", value: totals.total },
          { label: "Pending", value: totals.pending },
          { label: "Proforma / Payment", value: totals.inProgress },
          { label: "Tax invoiced", value: totals.invoiced },
        ].map((t) => (
          <div key={t.label} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-3">
            <p className="text-xs text-slate-400 uppercase tracking-wide">{t.label}</p>
            <p className="text-[16px] font-bold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">{inr(t.value)}</p>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-1.5 mb-4 flex-wrap">
        {(["all", "pending", "proforma_sent", "payment_received", "final_invoiced"] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-full text-[13px] font-medium transition-colors ${
              filter === f
                ? "bg-teal-600 text-white"
                : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
            }`}
          >
            {f === "all" ? "All" : STATUS_LABEL[f]}
          </button>
        ))}
      </div>
      {filtered.length === 0 ? (
        <p className="text-sm text-slate-400 py-8 text-center">No tranches here yet -- they&apos;re generated automatically once a candidate is marked placed.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[14px] tabular-nums">
            <thead>
              <tr className="text-left text-[12px] text-slate-500 border-b border-slate-200 dark:border-slate-800 font-medium">
                <th className="py-2 pr-3">Candidate</th>
                <th className="py-2 pr-3">Mandate</th>
                <th className="py-2 pr-3">Tranche</th>
                <th className="py-2 pr-3">Amount (incl. GST)</th>
                <th className="py-2 pl-3 text-right">Where it is, and next step</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <TrancheRowLine key={r.id} row={r} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function TrancheRowLine({ row }: { row: TrancheRow }) {
  return (
    <tr className="border-b border-slate-100 align-top dark:border-slate-800">
      <td className="py-3 pr-3 font-medium text-slate-800 dark:text-slate-200">{row.candidate_name}</td>
      <td className="py-3 pr-3 text-slate-500 dark:text-slate-400">
        {row.role_title} · {row.client_name}
      </td>
      <td className="py-3 pr-3 text-slate-600 dark:text-slate-400">
        {row.label} ({row.split_pct}%)
      </td>
      <td className="py-3 pr-3 font-medium text-slate-800 dark:text-slate-200 tabular-nums">{inr(withGst(row.amount_lakhs))}</td>
      <td className="py-3 pl-3">
        <FeeFlow fee={row.fee} linkId={row.link_id} candidate={row.candidate_name} client={row.client_name} joinedOn={row.joined_on} hasClientLink={row.has_client_link} />
      </td>
    </tr>
  );
}

// Sends a clearly-marked sample invoice email to the owner's CC address only,
// to see which sender address it arrives from. Uses no invoice number.
function SampleEmailButton() {
  const [state, setState] = useState<"idle" | "sending">("idle");
  const [msg, setMsg] = useState<string | null>(null);
  async function send() {
    setState("sending");
    setMsg(null);
    const res = await fetch("/api/admin/invoice-email-test", { method: "POST" });
    const json = await res.json().catch(() => ({ ok: false, error: "Send failed" }));
    setState("idle");
    setMsg(
      json.ok
        ? `Sample sent to ${json.to}. Check which address it came from (intended: ${json.intendedFrom}; mailbox used: ${json.sentVia}).`
        : json.error ?? "Send failed"
    );
  }
  return (
    <div className="mb-3 flex items-center gap-3 flex-wrap">
      <button
        onClick={send}
        disabled={state === "sending"}
        className="text-[13px] text-teal-600 hover:underline disabled:opacity-50"
      >
        {state === "sending" ? "Sending…" : "Send a sample invoice email to me"}
      </button>
      {msg && <span className="text-[13px] text-slate-500">{msg}</span>}
    </div>
  );
}
