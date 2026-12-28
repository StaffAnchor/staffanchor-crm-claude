import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { COMMISSION_LABEL, COMMISSION_TONE, niceDate, rupees, type CommissionStatus } from "@/lib/partner-commission";

type Row = {
  id: string; role_title: string; candidate_name: string | null; status: CommissionStatus; commission_pct: number; guarantee_days: number;
  annual_ctc: number | null; amount: number | null; joined_on: string | null; eligible_on: string | null; days_left: number | null;
  paid_on: string | null; payment_reference: string | null;
  tds_pct: number | null; tds_amount: number | null; net_paid: number | null;
};

// What the partner has earned, what is on its way, and when each one becomes payable.
export default async function PartnerCommissionsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data } = await supabase.rpc("partner_my_commissions");
  const rows = (data ?? []) as Row[];
  const sum = (f: (r: Row) => boolean) => rows.filter(f).reduce((s, r) => s + Number(r.amount ?? 0), 0);
  const paid = rows.filter((r) => r.status === "paid").reduce((t, r) => t + Number(r.net_paid ?? r.amount ?? 0), 0);
  const approved = sum((r) => r.status === "approved");
  const waiting = sum((r) => ["guarantee_active", "awaiting_joining", "awaiting_approval", "on_hold"].includes(r.status));

  const cards = [
    { label: "Paid to you (after TDS)", value: paid, tone: "text-emerald-700" },
    { label: "Approved, payment coming", value: approved, tone: "text-teal-700" },
    { label: "Still to be earned", value: waiting, tone: "text-slate-900" },
  ];

  return (
    <main className="mx-auto max-w-[1100px] px-3 py-6 md:px-5">
      <h1 className="text-xl font-semibold tracking-tight text-slate-900">Your commissions</h1>
      <p className="mt-1 max-w-2xl text-[14px] text-slate-500">
        You earn when someone you sent joins and completes the guarantee period. After that StaffAnchor checks the placement and pays you. Nothing is paid on the joining date itself. TDS is deducted at source when you are paid, and the amounts below are before TDS until then.
      </p>

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        {cards.map((c) => (
          <div key={c.label} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-[13px] text-slate-500">{c.label}</p>
            <p className={`mt-1 text-2xl font-semibold tabular-nums ${c.tone}`}>{rupees(c.value)}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 space-y-3">
        {rows.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
            <p className="text-[15px] font-medium text-slate-900">No placements yet</p>
            <p className="mt-1 text-[14px] text-slate-500">When a candidate you sent is placed, it appears here with the date you become eligible.</p>
          </div>
        )}
        {rows.map((r) => {
          const done = r.days_left != null ? Math.max(0, Math.min(100, Math.round(((r.guarantee_days - r.days_left) / r.guarantee_days) * 100))) : 0;
          return (
            <div key={r.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-semibold text-slate-900">{r.candidate_name ?? "Candidate"}</p>
                  <p className="truncate text-[13px] text-slate-500">{r.role_title}</p>
                </div>
                <div className="text-right">
                  <p className="text-lg font-semibold tabular-nums text-slate-900">{rupees(r.amount)}</p>
                  <span className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${COMMISSION_TONE[r.status]}`}>{COMMISSION_LABEL[r.status]}</span>
                </div>
              </div>
              <p className="mt-2 text-[13px] tabular-nums text-slate-500">
                {rupees(r.annual_ctc)} CTC × {Number(r.commission_pct).toFixed(2)}% = {rupees(r.amount)} · {r.guarantee_days}-day guarantee
              </p>
              {r.status === "guarantee_active" && r.eligible_on && (
                <div className="mt-3">
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-sky-500" style={{ width: `${done}%` }} /></div>
                  <p className="mt-1.5 text-[13px] text-slate-500">Joined {niceDate(r.joined_on)} · {r.days_left} days left · eligible on {niceDate(r.eligible_on)}</p>
                </div>
              )}
              {r.status === "awaiting_joining" && <p className="mt-2 text-[13px] text-slate-500">The guarantee period starts once the joining date is confirmed.</p>}
              {r.status === "awaiting_approval" && <p className="mt-2 text-[13px] text-slate-500">The guarantee period is complete. StaffAnchor is checking it before approving payment.</p>}
              {r.status === "on_hold" && <p className="mt-2 text-[13px] text-rose-700">This is on hold. StaffAnchor will update you.</p>}
              {r.status === "paid" && (
                <div className="mt-2 text-[13px] text-slate-500">
                  <p>Paid on {niceDate(r.paid_on)} · reference {r.payment_reference}</p>
                  {r.tds_amount != null && (
                    <p className="mt-1 tabular-nums">
                      Commission {rupees(r.amount)} − TDS {rupees(r.tds_amount)} ({Number(r.tds_pct)}%) = <span className="font-semibold text-emerald-700">{rupees(r.net_paid)} paid to you</span>
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </main>
  );
}
