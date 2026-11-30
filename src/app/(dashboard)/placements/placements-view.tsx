"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import DropDialog from "@/components/placements/drop-dialog";
import FeeFlow from "@/components/placements/fee-flow";
import { nextFeeStep, withGst, type FeeState, type FeeStep } from "@/lib/placements/fee-next";
import { applyStageChange } from "@/lib/mandate-stage";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { ChevronDown, ChevronRight } from "lucide-react";

export type RetentionCheckin = {
  id: string;
  checkin_type: string;
  due_date: string;
  completed_at: string | null;
  outcome: string | null;
  notes: string | null;
};

export type PlacementRow = {
  linkId: string;
  candidateId: string;
  mandateId: string;
  candidateName: string;
  ownerId: string | null;
  roleTitle: string;
  clientName: string;
  hasClientLink: boolean;
  feePercentage: number | null;
  dateOfJoining: string | null;
  offeredFixedCtc: number | null;
  fallbackCtc: number | null; // candidate's expected/current CTC, used if Offered CTC isn't set yet
  joinStatus: string | null; // null = awaiting confirmation
  joinStatusUpdatedAt: string | null;
  stageUpdatedAt: string;
  // 30/90/180-day post-placement retention check-ins, auto-generated the
  // moment this link is placed+joined (see fn_create_retention_checkins)
  // -- folded in here (formerly a separate /retention page) so DOJ,
  // confirmation, and the follow-ups it drives all live in one place.
  checkins: RetentionCheckin[];
  /** Admin only: this placement's live fees. */
  fees?: FeeState[];
};

const JOIN_STATUS_TONE: Record<string, string> = {
  joined_on_time: "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400",
  joined_postponed: "bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-400",
  did_not_join: "bg-rose-50 text-rose-700 dark:bg-rose-900/20 dark:text-rose-400",
};

const CHECKIN_LABEL: Record<string, string> = { "30_day": "30-day", "90_day": "90-day", "180_day": "180-day" };
const RETENTION_OUTCOME_LABEL: Record<string, string> = {
  active_no_issues: "Active, no issues",
  strong_performer: "Strong performer",
  performance_concern: "Performance concern",
  attrited: "Attrited",
};
const RETENTION_OUTCOME_TONE: Record<string, BadgeTone> = {
  active_no_issues: "neutral",
  strong_performer: "success",
  performance_concern: "warning",
  attrited: "danger",
};

function isCheckinOverdue(dueDate: string, completedAt: string | null) {
  return !completedAt && new Date(dueDate) < new Date(new Date().toDateString());
}

const GST_RATE = 0.18;

function inr(n: number | null): string {
  if (n == null || Number.isNaN(n)) return "—";
  return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

// Effective CTC this placement bills against -- the placement-specific
// Offered CTC when an admin has set one, else the candidate's general
// expected/current CTC as a fallback so billing isn't just blank for
// every placement made before this field existed.
function effectiveCtc(row: PlacementRow): number | null {
  return row.offeredFixedCtc ?? row.fallbackCtc;
}

function billingBreakdown(row: PlacementRow): { ctc: number; fee: number; billing: number; gst: number; total: number } | null {
  const ctc = effectiveCtc(row);
  if (ctc == null || row.feePercentage == null) return null;
  const billing = (ctc * row.feePercentage) / 100;
  const gst = billing * GST_RATE;
  return { ctc, fee: row.feePercentage, billing, gst, total: billing + gst };
}

type MoneyKey = "invoice" | "send" | "payment" | "tax" | "paid";

// What is waiting to be done with the money, in the order it happens. A tile filters the table.
const MONEY: { key: MoneyKey; label: string; steps: FeeStep[] }[] = [
  { key: "invoice", label: "To invoice", steps: ["make_proforma"] },
  { key: "send", label: "Made, not sent", steps: ["send_proforma", "send_tax"] },
  { key: "payment", label: "Waiting for payment", steps: ["await_payment"] },
  { key: "tax", label: "Paid, tax invoice due", steps: ["make_tax"] },
  { key: "paid", label: "Complete", steps: ["done"] },
];

export default function PlacementsView({
  initialRows,
  fetchError,
  isAdmin,
  currentUserId,
}: {
  initialRows: PlacementRow[];
  fetchError: string | null;
  isAdmin: boolean;
  currentUserId: string;
}) {
  const router = useRouter();
  const supabase = createClient();
  const [rows, setRows] = useState(initialRows);
  // After a save the server sends fresh rows: take them, or the table keeps showing the old status until a reload.
  const [seen, setSeen] = useState(initialRows);
  if (seen !== initialRows) {
    setSeen(initialRows);
    setRows(initialRows);
  }
  const [money, setMoney] = useState<MoneyKey | null>(null);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [dojDrafts, setDojDrafts] = useState<Record<string, string>>({});
  const [ctcDrafts, setCtcDrafts] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState<"all" | "awaiting" | "joined_on_time" | "joined_postponed" | "did_not_join">("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [dropRow, setDropRow] = useState<PlacementRow | null>(null);

  const totals = useMemo(() => {
    let awaiting = 0;
    let finalBilling = 0;
    let missingBillingInputs = 0;
    let overdueCheckins = 0;
    for (const r of rows) {
      if (!r.joinStatus) awaiting++;
      const b = billingBreakdown(r);
      if (b) finalBilling += b.total;
      else missingBillingInputs++;
      overdueCheckins += r.checkins.filter((c) => isCheckinOverdue(c.due_date, c.completed_at)).length;
    }
    return { total: rows.length, awaiting, finalBilling, missingBillingInputs, overdueCheckins };
  }, [rows]);

  const moneyTiles = useMemo(
    () =>
      MONEY.map((m) => {
        const fees = rows.flatMap((r) => r.fees ?? []).filter((f) => m.steps.includes(nextFeeStep(f)));
        return { ...m, count: fees.length, total: fees.reduce((sum, f) => sum + withGst(f.amount), 0) };
      }),
    [rows]
  );

  const visibleRows = useMemo(() => {
    const steps = MONEY.find((m) => m.key === money)?.steps;
    return rows
      .filter((r) => (statusFilter === "all" ? true : statusFilter === "awaiting" ? !r.joinStatus : r.joinStatus === statusFilter))
      .filter((r) => !steps || (r.fees ?? []).some((f) => steps.includes(nextFeeStep(f))));
  }, [rows, statusFilter, money]);

  async function saveJoiningDate(row: PlacementRow) {
    const next = dojDrafts[row.linkId];
    if (!next || next === row.dateOfJoining) return;
    setSavingId(row.linkId);
    setMessage(null);
    try {
      await applyStageChange(supabase, {
        linkId: row.linkId,
        candidateId: row.candidateId,
        mandateId: row.mandateId,
        candidateName: row.candidateName,
        mandateLabel: `${row.roleTitle} — ${row.clientName}`,
        previousStage: "placed",
        newStage: "placed",
        source: "recruiter",
        dateOfJoining: next,
        existingDateOfJoining: row.dateOfJoining,
      });
      setRows((prev) => prev.map((r) => (r.linkId === row.linkId ? { ...r, dateOfJoining: next } : r)));
      setDojDrafts((prev) => {
        const copy = { ...prev };
        delete copy[row.linkId];
        return copy;
      });
      router.refresh();
    } catch (e) {
      setMessage({ type: "error", text: e instanceof Error ? e.message : "Failed to save joining date." });
    } finally {
      setSavingId(null);
    }
  }

  async function saveJoinStatus(row: PlacementRow, status: string) {
    setSavingId(row.linkId);
    setMessage(null);
    const nowIso = new Date().toISOString();
    const { error } = await supabase
      .from("candidate_mandate_links")
      .update({ join_status: status || null, join_status_updated_by: currentUserId, join_status_updated_at: nowIso })
      .eq("id", row.linkId);
    setSavingId(null);
    if (error) {
      setMessage({ type: "error", text: `Couldn't save confirmation: ${error.message}` });
      return;
    }
    setRows((prev) =>
      prev.map((r) => (r.linkId === row.linkId ? { ...r, joinStatus: status || null, joinStatusUpdatedAt: nowIso } : r))
    );
  }

  async function saveOfferedCtc(row: PlacementRow) {
    const raw = ctcDrafts[row.linkId];
    if (raw === undefined) return;
    const parsed = raw.trim() === "" ? null : Number(raw);
    if (raw.trim() !== "" && (Number.isNaN(parsed) || (parsed as number) < 0)) {
      setMessage({ type: "error", text: "Offered CTC must be a positive number." });
      return;
    }
    setSavingId(row.linkId);
    setMessage(null);
    const { error } = await supabase.rpc("admin_set_offered_ctc", { p_link_id: row.linkId, p_offered_ctc: parsed });
    setSavingId(null);
    if (error) {
      setMessage({ type: "error", text: `Couldn't save Offered CTC: ${error.message}` });
      return;
    }
    setRows((prev) => prev.map((r) => (r.linkId === row.linkId ? { ...r, offeredFixedCtc: parsed } : r)));
    setCtcDrafts((prev) => {
      const copy = { ...prev };
      delete copy[row.linkId];
      return copy;
    });
    router.refresh();
  }

  async function saveCheckinOutcome(row: PlacementRow, checkinId: string, outcome: string, notes: string) {
    if (!outcome) return;
    setSavingId(checkinId);
    setMessage(null);
    const { error } = await supabase
      .from("placement_retention_checkins")
      .update({ outcome, notes: notes.trim() || null, completed_at: new Date().toISOString() })
      .eq("id", checkinId);
    setSavingId(null);
    if (error) {
      setMessage({ type: "error", text: `Couldn't save check-in outcome: ${error.message}` });
      return;
    }
    setRows((prev) =>
      prev.map((r) =>
        r.linkId !== row.linkId
          ? r
          : {
              ...r,
              checkins: r.checkins.map((c) =>
                c.id === checkinId ? { ...c, outcome, notes: notes.trim() || null, completed_at: new Date().toISOString() } : c
              ),
            }
      )
    );
    // Someone who left inside the guarantee costs the fee: offer to record it and cancel the billing right away.
    if (outcome === "attrited") {
      const joined = row.dateOfJoining ? Math.round((Date.now() - new Date(`${row.dateOfJoining}T00:00:00Z`).getTime()) / 86_400_000) : null;
      if (joined !== null && joined <= 90) {
        setDropRow(row);
      }
    }
    router.refresh();
  }

  return (
    <div>
      {message && (
        <div
          className={`mb-4 px-4 py-2 rounded-ros-md text-xs font-medium ${
            message.type === "success" ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"
          }`}
        >
          {message.text}
        </div>
      )}
      {fetchError && (
        <div className="mb-4 px-4 py-2 rounded-ros-md text-xs font-medium bg-red-50 text-red-700">Couldn&apos;t load placements: {fetchError}</div>
      )}

      {isAdmin ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-3">
            {moneyTiles.map((t) => (
              <button key={t.key} type="button" aria-pressed={money === t.key} onClick={() => setMoney(money === t.key ? null : t.key)} className={`rounded-xl border p-4 text-left ${money === t.key ? "border-teal-600 bg-teal-50 dark:bg-teal-950/30" : "border-slate-200 bg-white hover:border-teal-400 dark:border-slate-700 dark:bg-slate-900"}`}>
                <p className="text-xs text-slate-500 uppercase tracking-wide">{t.label}</p>
                <p className="mt-0.5 text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">{inr(t.total)}</p>
                <p className="text-[12px] text-slate-500">{t.count} fee{t.count === 1 ? "" : "s"}</p>
              </button>
            ))}
          </div>
          <p className="mb-5 text-[12px] text-slate-500">
            {totals.total} placed · {totals.awaiting} awaiting joining confirmation · {totals.overdueCheckins} overdue check-in{totals.overdueCheckins === 1 ? "" : "s"}
            {totals.missingBillingInputs > 0 ? ` · ${totals.missingBillingInputs} missing CTC or fee %` : ""} · amounts include 18% GST
          </p>
        </>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-4">
          <p className="text-xs text-slate-400 uppercase tracking-wide">Total placed</p>
          <p className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-0.5">{totals.total}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-4">
          <p className="text-xs text-slate-400 uppercase tracking-wide">Awaiting confirmation</p>
          <p className="text-lg font-bold text-amber-600 mt-0.5">{totals.awaiting}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-4">
          <p className="text-xs text-slate-400 uppercase tracking-wide">Final billing value (incl. 18% GST)</p>
          <p className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-0.5">{inr(totals.finalBilling)}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-4">
          <p className="text-xs text-slate-400 uppercase tracking-wide">Missing CTC / billing % </p>
          <p className="text-lg font-bold text-rose-600 mt-0.5">{totals.missingBillingInputs}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-4">
          <p className="text-xs text-slate-400 uppercase tracking-wide">Overdue check-ins</p>
          <p className="text-lg font-bold text-rose-600 mt-0.5">{totals.overdueCheckins}</p>
        </div>
      </div>
      )}

      <div className="flex items-center gap-1.5 mb-3">
        {(
          [
            { key: "all", label: "All" },
            { key: "awaiting", label: "Awaiting confirmation" },
            { key: "joined_on_time", label: "Joined on time" },
            { key: "joined_postponed", label: "Postponed" },
            { key: "did_not_join", label: "Did not join" },
          ] as const
        ).map((f) => (
          <button
            key={f.key}
            onClick={() => setStatusFilter(f.key)}
            className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
              statusFilter === f.key
                ? "bg-teal-600 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900"
                : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400 text-xs uppercase tracking-wide">
            <tr>
              <th className="w-8 px-2 py-2"></th>
              <th className="text-left px-3 py-2">Candidate</th>
              <th className="text-left px-3 py-2">Client and role</th>
              <th className="text-left px-3 py-2">Joining date</th>
              <th className="text-left px-3 py-2">Confirmation</th>
              <th className="text-left px-3 py-2">Offered CTC</th>
              <th className="text-right px-3 py-2">{isAdmin ? "Fee, incl. GST, and next step" : "Billing, incl. GST"}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {visibleRows.map((row) => {
              const breakdown = billingBreakdown(row);
              const dojDraft = dojDrafts[row.linkId] ?? row.dateOfJoining ?? "";
              const dojDirty = dojDraft !== (row.dateOfJoining ?? "");
              const ctcDraft = ctcDrafts[row.linkId] ?? (row.offeredFixedCtc != null ? String(row.offeredFixedCtc) : "");
              const ctcDirty = ctcDraft !== (row.offeredFixedCtc != null ? String(row.offeredFixedCtc) : "");
              const usingFallbackCtc = row.offeredFixedCtc == null && row.fallbackCtc != null;
              const isExpanded = expandedId === row.linkId;
              const overdueForRow = row.checkins.filter((c) => isCheckinOverdue(c.due_date, c.completed_at)).length;
              return (
                <Fragment key={row.linkId}>
                <tr className="align-top">
                  <td className="px-2 py-2.5">
                    <button
                      onClick={() => setExpandedId(isExpanded ? null : row.linkId)}
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      title="Retention check-ins"
                    >
                      {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    </button>
                  </td>
                  <td className="px-3 py-2.5">
                    <Link target="_blank" rel="noopener noreferrer" href={`/candidates/${row.candidateId}`} className="font-medium text-teal-600 dark:text-teal-400 hover:underline">
                      {row.candidateName}
                    </Link>
                    {overdueForRow > 0 && (
                      <span className="ml-1.5 inline-block">
                        <Badge tone="danger" size="sm">
                          {overdueForRow} overdue check-in{overdueForRow > 1 ? "s" : ""}
                        </Badge>
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <p className="text-slate-800 dark:text-slate-200">{row.clientName}</p>
                    <Link href={`/mandates/${row.mandateId}`} className="text-[13px] text-slate-500 dark:text-slate-400 hover:text-teal-600 hover:underline">
                      {row.roleTitle}
                    </Link>
                    {!row.hasClientLink && (
                      <div className="text-xs text-rose-500 mt-0.5">Mandate not linked to a client record — billing can&apos;t compute</div>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="date"
                        value={dojDraft}
                        onChange={(e) => setDojDrafts((prev) => ({ ...prev, [row.linkId]: e.target.value }))}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-1 text-[13px]"
                      />
                      {dojDirty && (
                        <button
                          onClick={() => saveJoiningDate(row)}
                          disabled={savingId === row.linkId}
                          className="text-xs font-medium text-teal-600 hover:underline disabled:opacity-40"
                        >
                          Save
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <select
                      value={row.joinStatus ?? ""}
                      onChange={(e) => saveJoinStatus(row, e.target.value)}
                      disabled={savingId === row.linkId}
                      className={`rounded-full text-xs font-medium px-2 py-1 border-0 disabled:opacity-40 ${
                        row.joinStatus ? JOIN_STATUS_TONE[row.joinStatus] : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                      }`}
                    >
                      <option value="">Awaiting confirmation</option>
                      <option value="joined_on_time">Joined on time</option>
                      <option value="joined_postponed">Joined — date postponed</option>
                      <option value="did_not_join">Did not join</option>
                    </select>
                  </td>
                  <td className="px-3 py-2.5">
                    {isAdmin ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          placeholder={row.fallbackCtc != null ? String(row.fallbackCtc) : "—"}
                          value={ctcDraft}
                          onChange={(e) => setCtcDrafts((prev) => ({ ...prev, [row.linkId]: e.target.value }))}
                          className="w-24 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-1 text-[13px]"
                        />
                        {ctcDirty && (
                          <button
                            onClick={() => saveOfferedCtc(row)}
                            disabled={savingId === row.linkId}
                            className="text-xs font-medium text-teal-600 hover:underline disabled:opacity-40"
                          >
                            Save
                          </button>
                        )}
                      </div>
                    ) : (
                      <span className="text-slate-700 dark:text-slate-300">
                        {row.offeredFixedCtc != null ? inr(row.offeredFixedCtc) : usingFallbackCtc ? `${inr(row.fallbackCtc)} (est.)` : "—"}
                      </span>
                    )}
                    {isAdmin && usingFallbackCtc && (
                      <div className="text-xs text-amber-600 mt-0.5">Not set — using candidate&apos;s expected CTC as estimate</div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    {isAdmin && row.fees && row.fees.length > 0 ? (
                      <div className="space-y-3">
                        {row.fees.map((f) => (
                          <div key={f.id}>
                            <p className="mb-1 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {inr(withGst(f.amount))}
                              <span className="ml-1.5 text-[12px] font-normal text-slate-500">{row.fees!.length > 1 ? `${f.label} · ` : ""}{inr(f.amount)} + GST</span>
                            </p>
                            <FeeFlow fee={f} linkId={row.linkId} candidate={row.candidateName} client={row.clientName} joinedOn={row.dateOfJoining} hasClientLink={row.hasClientLink} />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <>
                        <p className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{breakdown ? inr(breakdown.total) : "—"}</p>
                        <p className="text-[12px] tabular-nums text-slate-500 dark:text-slate-400">
                          {row.feePercentage != null ? (
                            breakdown ? `${row.feePercentage}% = ${inr(breakdown.billing)} + GST ${inr(breakdown.gst)}` : `${row.feePercentage}% fee`
                          ) : (
                            <span className="text-rose-500">Fee % not set</span>
                          )}
                        </p>
                        {isAdmin && <p className="text-[12px] text-amber-700">No fee raised yet. Check the Offered CTC and the client&apos;s fee %.</p>}
                      </>
                    )}
                  </td>
                </tr>
                {isExpanded && (
                  <tr key={`${row.linkId}-retention`} className="bg-slate-50/60 dark:bg-slate-800/30">
                    <td></td>
                    <td colSpan={6} className="px-3 py-3">
                      <RetentionCheckins row={row} savingId={savingId} onSaveOutcome={saveCheckinOutcome} />
                      {(
                        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-3 dark:border-slate-700">
                          <button type="button" onClick={() => setDropRow(row)} className="rounded-lg border border-rose-300 px-3 py-1.5 text-[13px] font-semibold text-rose-700 hover:bg-rose-50">Dropped within 90 days</button>
                          <span className="text-[12px] text-slate-500">Left or never joined inside the guarantee? This cancels the billing, paid or unpaid.</span>
                        </div>
                      )}
                    </td>
                  </tr>
                )}
                </Fragment>
              );
            })}
            {visibleRows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-slate-400 text-[13px]">
                  No placements in this view.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {dropRow && (
        <DropDialog
          linkId={dropRow.linkId}
          candidateName={dropRow.candidateName}
          clientName={dropRow.clientName}
          joined={dropRow.dateOfJoining}
          onCancel={() => setDropRow(null)}
          onDone={(r) => {
            const gone = dropRow;
            setRows((prev) => prev.filter((x) => x.linkId !== gone.linkId));
            setDropRow(null);
            setMessage({ type: "success", text: `${gone.candidateName} moved to Dropped. ${r.cancelled} fee${r.cancelled === 1 ? "" : "s"} cancelled${r.refundDue ? `, ${r.refundDue} already paid so a refund is due` : ""}${r.emailed.length ? `. ${r.emailed[0]} was already emailed to the client: let them know it is cancelled` : ""}.` });
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

// Per-candidate retention check-in strip, shown when a Placements row is
// expanded -- same 30/90/180-day outcome-logging flow the standalone
// /retention page had, just scoped to one row instead of a flat list of
// every candidate's every check-in.
function RetentionCheckins({
  row,
  savingId,
  onSaveOutcome,
}: {
  row: PlacementRow;
  savingId: string | null;
  onSaveOutcome: (row: PlacementRow, checkinId: string, outcome: string, notes: string) => void;
}) {
  if (row.checkins.length === 0) {
    return <p className="text-[13px] text-slate-400">No retention check-ins yet -- these auto-generate once a joining date is on file.</p>;
  }

  return (
    <div className="space-y-2">
      {row.checkins.map((c) => (
        <RetentionCheckinRow key={c.id} checkin={c} saving={savingId === c.id} onSave={(outcome, notes) => onSaveOutcome(row, c.id, outcome, notes)} />
      ))}
    </div>
  );
}

function RetentionCheckinRow({
  checkin,
  saving,
  onSave,
}: {
  checkin: RetentionCheckin;
  saving: boolean;
  onSave: (outcome: string, notes: string) => void;
}) {
  const [outcome, setOutcome] = useState(checkin.outcome ?? "");
  const [notes, setNotes] = useState(checkin.notes ?? "");
  const overdue = isCheckinOverdue(checkin.due_date, checkin.completed_at);

  return (
    <div className="flex items-start gap-3 flex-wrap bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-lg px-3 py-2">
      <div className="flex items-center gap-1.5 min-w-[160px]">
        <Badge tone="neutral" size="sm">
          {CHECKIN_LABEL[checkin.checkin_type] ?? checkin.checkin_type}
        </Badge>
        {checkin.completed_at ? (
          checkin.outcome && (
            <Badge tone={RETENTION_OUTCOME_TONE[checkin.outcome] ?? "neutral"} size="sm">
              {RETENTION_OUTCOME_LABEL[checkin.outcome] ?? checkin.outcome}
            </Badge>
          )
        ) : overdue ? (
          <Badge tone="danger" size="sm">
            Overdue
          </Badge>
        ) : (
          <Badge tone="info" size="sm">
            Upcoming
          </Badge>
        )}
      </div>
      <p className="text-xs text-slate-400">Due {new Date(checkin.due_date).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</p>

      {!checkin.completed_at ? (
        <div className="flex items-center gap-1.5 flex-wrap ml-auto">
          <select
            value={outcome}
            onChange={(e) => setOutcome(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-xs"
          >
            <option value="">Log outcome...</option>
            {Object.entries(RETENTION_OUTCOME_LABEL).map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </select>
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes (optional)"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-xs w-40"
          />
          <button
            onClick={() => onSave(outcome, notes)}
            disabled={!outcome || saving}
            className="rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-medium px-2.5 py-1"
          >
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      ) : (
        checkin.notes && <p className="ml-auto text-xs text-slate-500 dark:text-slate-400">{checkin.notes}</p>
      )}
    </div>
  );
}
