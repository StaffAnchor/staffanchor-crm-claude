"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { COMMISSION_LABEL, COMMISSION_TONE, niceDate, rupees, type CommissionStatus } from "@/lib/partner-commission";

export type CommissionRow = {
  id: string; mandate_id: string; role_title: string; client_name: string | null; candidate_name: string | null; partner_name: string | null; agency_name: string | null;
  status: CommissionStatus; commission_pct: number; guarantee_days: number; annual_ctc: number | null; amount: number | null; joined_on: string | null;
  eligible_on: string | null; hold_reason: string | null; held_auto: boolean; paid_on: string | null; payment_reference: string | null; cancel_reason: string | null; payout_status: string;
  tds_pct: number | null; tds_amount: number | null; net_paid: number | null;
};

type Action = "approve" | "hold" | "release" | "cancel" | "mark_paid";
const FILTERS = [
  { key: "action", label: "Needs you" },
  { key: "guarantee", label: "In guarantee" },
  { key: "approved", label: "Approved" },
  { key: "paid", label: "Paid" },
  { key: "all", label: "All" },
] as const;
type Filter = (typeof FILTERS)[number]["key"];

const matches = (r: CommissionRow, f: Filter) =>
  f === "all" ? true
  : f === "action" ? r.status === "awaiting_approval" || r.status === "on_hold"
  : f === "guarantee" ? r.status === "guarantee_active" || r.status === "awaiting_joining"
  : f === "approved" ? r.status === "approved"
  : r.status === "paid";

export default function CommissionsBoard({ rows }: { rows: CommissionRow[] }) {
  const router = useRouter();
  const supabase = createClient();
  const needs = rows.filter((r) => matches(r, "action")).length;
  const [filter, setFilter] = useState<Filter>(needs > 0 ? "action" : "all");
  const [dlg, setDlg] = useState<{ row: CommissionRow; action: Action } | null>(null);
  const [note, setNote] = useState("");
  const [ref, setRef] = useState("");
  const [paidOn, setPaidOn] = useState(new Date().toISOString().slice(0, 10));
  // Suggested starting rate; the right rate is decided with the CA and can differ by partner (for example a company, or no PAN).
  const [tds, setTds] = useState("2");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const shown = rows.filter((r) => matches(r, filter));

  function open(row: CommissionRow, action: Action) { setDlg({ row, action }); setNote(""); setRef(""); setErr(null); }

  const tdsNum = Number(tds);
  const tdsOk = tds.trim() !== "" && Number.isFinite(tdsNum) && tdsNum >= 0 && tdsNum <= 30;
  const gross = Number(dlg?.row.amount ?? 0);
  const tdsCut = tdsOk ? Math.round(gross * tdsNum) / 100 : 0;

  // TDS already deducted in the paid rows, so it is easy to see what to deposit.
  const paidRows = rows.filter((r) => r.status === "paid" && r.tds_amount != null);
  const tdsTotal = paidRows.reduce((t, r) => t + Number(r.tds_amount ?? 0), 0);

  async function run(row: CommissionRow, action: Action, n?: string, reference?: string, date?: string, tdsPct?: number) {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("admin_decide_partner_commission", { p_id: row.id, p_action: action, p_note: n ?? null, p_reference: reference ?? null, p_paid_on: date ?? null, p_tds_pct: tdsPct ?? null });
    setBusy(false);
    if (error) { setErr(error.message); return false; }
    setDlg(null); router.refresh(); return true;
  }

  const title: Record<Action, string> = { approve: "Approve for payment", hold: "Put on hold", release: "Lift the hold", cancel: "Cancel this commission", mark_paid: "Record payment" };

  return (
    <div>
      <p className="mb-3 text-[13px] text-slate-500">
        A commission appears when a candidate a partner sent is marked Placed. It becomes payable only after the guarantee period, and only once you approve it. This page records a payment you made elsewhere; it never moves money.
      </p>
      {paidRows.length > 0 && (
        <p className="mb-3 rounded-lg bg-slate-50 px-3 py-2 text-[13px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          TDS deducted from partners so far: <span className="font-semibold tabular-nums">{rupees(tdsTotal)}</span> across {paidRows.length} payment{paidRows.length === 1 ? "" : "s"}. This is what you hold to deposit with the government.
        </p>
      )}
      <div className="mb-3 flex flex-wrap gap-1.5">
        {FILTERS.map((f) => (
          <button key={f.key} onClick={() => setFilter(f.key)} className={`rounded-full px-3 py-1 text-[13px] font-medium ${filter === f.key ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"}`}>
            {f.label}{f.key === "action" && needs > 0 ? ` ${needs}` : ""}
          </button>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
        <table className="w-full text-[14px] tabular-nums">
          <thead className="border-b border-slate-200 bg-slate-50/70 text-[12px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
            <tr>
              <th className="px-3 py-2 text-left">Candidate and role</th>
              <th className="px-3 py-2 text-left">Partner</th>
              <th className="px-3 py-2 text-right">Amount</th>
              <th className="px-3 py-2 text-left">Status</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {shown.map((r) => (
              <tr key={r.id} className="align-top hover:bg-slate-50 dark:hover:bg-slate-800/50">
                <td className="px-3 py-2.5">
                  <p className="font-medium text-slate-900 dark:text-slate-100">{r.candidate_name ?? "Candidate"}</p>
                  <p className="text-[13px] text-slate-500">{r.role_title}{r.client_name ? ` · ${r.client_name}` : ""}</p>
                </td>
                <td className="px-3 py-2.5 text-[13px] text-slate-600 dark:text-slate-400">
                  {r.partner_name ?? "-"}
                  {r.agency_name && <span className="block text-slate-400">{r.agency_name}</span>}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  <p className="font-medium text-slate-900 dark:text-slate-100">{rupees(r.amount)}</p>
                  <p className="text-xs text-slate-400">{rupees(r.annual_ctc)} × {Number(r.commission_pct).toFixed(2)}%</p>
                  {r.status === "paid" && r.tds_amount != null && <p className="text-xs text-slate-500">TDS {rupees(r.tds_amount)} ({Number(r.tds_pct)}%) · paid {rupees(r.net_paid)}</p>}
                </td>
                <td className="px-3 py-2.5 text-[13px]">
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${COMMISSION_TONE[r.status]}`}>{COMMISSION_LABEL[r.status]}</span>
                  {r.status === "guarantee_active" && <p className="mt-1 tabular-nums text-slate-500">Payable from {niceDate(r.eligible_on)}</p>}
                  {r.status === "awaiting_joining" && <p className="mt-1 text-slate-500">Set the joining date on the placement</p>}
                  {r.status === "on_hold" && <p className="mt-1 max-w-[260px] text-rose-700">{r.hold_reason}{r.held_auto ? " (held automatically)" : ""}</p>}
                  {r.status === "approved" && r.payout_status !== "verified" && <p className="mt-1 text-amber-700">Payout details not verified yet</p>}
                  {r.status === "paid" && <p className="mt-1 tabular-nums text-slate-500">{niceDate(r.paid_on)} · {r.payment_reference}</p>}
                  {r.status === "cancelled" && <p className="mt-1 max-w-[260px] text-slate-400">{r.cancel_reason}</p>}
                </td>
                <td className="px-3 py-2.5 text-right">
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {r.status === "awaiting_approval" && <button onClick={() => run(r, "approve")} disabled={busy} className="rounded-lg bg-teal-700 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-teal-800 disabled:opacity-50">Approve</button>}
                    {r.status === "approved" && <button onClick={() => open(r, "mark_paid")} className="rounded-lg bg-teal-700 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-teal-800">Record payment</button>}
                    {r.status === "on_hold" && <button onClick={() => open(r, "release")} className="rounded-lg bg-teal-700 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-teal-800">Lift hold</button>}
                    {["guarantee_active", "awaiting_approval", "approved", "awaiting_joining"].includes(r.status) && <button onClick={() => open(r, "hold")} className="rounded-lg px-3 py-1.5 text-[13px] font-medium text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 dark:text-slate-300 dark:ring-slate-700">Hold</button>}
                    {!["paid", "cancelled"].includes(r.status) && <button onClick={() => open(r, "cancel")} className="rounded-lg px-3 py-1.5 text-[13px] font-medium text-rose-700 ring-1 ring-rose-200 hover:bg-rose-50">Cancel</button>}
                  </div>
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-10 text-center text-slate-400">{rows.length === 0 ? "No partner placements yet. They appear here once a candidate a partner sent is marked Placed." : "Nothing in this view."}</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {!dlg && err && <p className="mt-2 text-[13px] text-rose-700">{err}</p>}

      {dlg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => !busy && setDlg(null)}>
          <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-[16px] font-semibold text-slate-900 dark:text-slate-100">{title[dlg.action]}</h3>
            <p className="mt-0.5 text-[13px] text-slate-500">{dlg.row.candidate_name} · {dlg.row.role_title} · {rupees(dlg.row.amount)}</p>
            {dlg.action === "mark_paid" ? (
              <div className="mt-4 space-y-3">
                <p className="rounded-lg bg-slate-50 p-3 text-[13px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">Pay {dlg.row.partner_name} the amount after TDS from your bank first, then record it here. Verify their payout details under Onboarding before you pay.</p>
                <label className="block text-[13px] font-medium text-slate-700 dark:text-slate-300">TDS rate deducted (%)
                  <input value={tds} onChange={(e) => setTds(e.target.value)} inputMode="decimal" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-800" />
                  <span className="mt-1 block text-xs font-normal text-slate-500">Confirm the right rate with your CA. Enter 0 if none was deducted.</span>
                </label>
                <dl className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200 p-3 text-center text-[13px] tabular-nums dark:border-slate-700">
                  <div><dt className="text-slate-500">Commission</dt><dd className="font-semibold">{rupees(gross)}</dd></div>
                  <div><dt className="text-slate-500">TDS</dt><dd className="font-semibold text-amber-700">{tdsOk ? rupees(tdsCut) : "-"}</dd></div>
                  <div><dt className="text-slate-500">Pay the partner</dt><dd className="font-semibold text-emerald-700">{tdsOk ? rupees(gross - tdsCut) : "-"}</dd></div>
                </dl>
                <label className="block text-[13px] font-medium text-slate-700 dark:text-slate-300">Payment reference<input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Bank transfer or UTR number" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800" /></label>
                <label className="block text-[13px] font-medium text-slate-700 dark:text-slate-300">Date paid<input type="date" max={new Date().toISOString().slice(0, 10)} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800" /></label>
              </div>
            ) : (
              <label className="mt-4 block text-[13px] font-medium text-slate-700 dark:text-slate-300">
                {dlg.action === "release" ? "How was this resolved?" : dlg.action === "hold" ? "Why is it on hold?" : "Why is it being cancelled?"}
                <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800" />
              </label>
            )}
            {dlg.action === "cancel" && <p className="mt-2 text-[13px] text-rose-700">Your note is shown to the partner. A cancelled commission cannot be paid or brought back.</p>}
            {err && <p className="mt-3 text-[13px] text-rose-700">{err}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setDlg(null)} disabled={busy} className="rounded-lg px-3 py-2 text-[13px] font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">Back</button>
              <button
                disabled={busy || (dlg.action === "mark_paid" && !tdsOk)}
                onClick={() => run(dlg.row, dlg.action, dlg.action === "mark_paid" ? undefined : note, dlg.action === "mark_paid" ? ref : undefined, dlg.action === "mark_paid" ? paidOn : undefined, dlg.action === "mark_paid" ? tdsNum : undefined)}
                className={`rounded-lg px-4 py-2 text-[13px] font-medium text-white disabled:opacity-50 ${dlg.action === "cancel" ? "bg-rose-600 hover:bg-rose-700" : "bg-teal-700 hover:bg-teal-800"}`}
              >{busy ? "Saving…" : title[dlg.action]}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
