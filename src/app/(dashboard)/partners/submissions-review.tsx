"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export type SubmissionRow = {
  id: string;
  code: string;
  partner_name: string | null;
  agency_name: string | null;
  mandate_id: string;
  role_title: string | null;
  client_name: string | null;
  full_name: string;
  email: string | null;
  phone: string | null;
  outcome: string;
  match_kind: string | null;
  matched_candidate_id: string | null;
  match_snapshot: {
    candidate?: { id: string; name: string; email: string; added: string; source: string };
    links?: { mandate_id: string; role: string; client: string | null; stage: string; at: string }[];
    partner_history?: { code: string; partner: string; role: string | null; outcome: string; at: string }[];
    original_code?: string;
    original_at?: string;
  } | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
};

export const KIND_LABEL: Record<string, string> = {
  in_database: "Already in our database",
  other_partner_other_role: "Already sent by another partner, for a different role",
  same_role_other_partner: "Already sent for this role by another partner",
  same_partner_same_role: "Sent twice by the same partner for this role",
  own_earlier_submission: "This partner's own earlier candidate, added to a new role",
};
const OUTCOME_LABEL: Record<string, { text: string; tone: string }> = {
  accepted: { text: "Accepted", tone: "bg-emerald-50 text-emerald-700" },
  approved: { text: "Approved by you", tone: "bg-emerald-50 text-emerald-700" },
  needs_review: { text: "To check", tone: "bg-amber-50 text-amber-700" },
  duplicate_rejected: { text: "Blocked as duplicate", tone: "bg-slate-100 text-slate-600" },
  declined: { text: "Declined by you", tone: "bg-rose-50 text-rose-700" },
};
const when = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

// Candidates a partner sent in that we already know about. Nothing is added until you decide, and approving never changes who the person belongs to.
export function SubmissionsToCheck({ rows }: { rows: SubmissionRow[] }) {
  const router = useRouter();
  const supabase = createClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<Record<string, string>>({});

  async function decide(id: string, approve: boolean) {
    setBusy(id);
    setError((e) => ({ ...e, [id]: "" }));
    const { error: err } = await supabase.rpc("admin_decide_partner_submission", { p_id: id, p_approve: approve, p_note: notes[id] ?? null });
    setBusy(null);
    if (err) return setError((e) => ({ ...e, [id]: err.message }));
    router.refresh();
  }

  if (rows.length === 0) return <div className="rounded-xl border border-slate-200 bg-white px-4 py-6 text-center text-[14px] text-slate-400 dark:border-slate-700 dark:bg-slate-900">No partner candidate is waiting for a check.</div>;
  return (
    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-700 dark:bg-slate-900">
      {rows.map((r) => {
        const snap = r.match_snapshot ?? {};
        return (
          <div key={r.id} className="p-4">
            <p className="text-[14px] text-slate-900 dark:text-slate-100">
              <span className="font-medium">{r.partner_name ?? "A partner"}</span>
              {r.agency_name ? <span className="text-slate-400"> ({r.agency_name})</span> : null} sent <span className="font-medium">{r.full_name}</span> for{" "}
              <Link href={`/mandates/${r.mandate_id}`} className="font-medium text-teal-700 hover:underline">{r.role_title}</Link>
              <span className="ml-2 text-[12px] text-slate-400">{r.code} · {when(r.created_at)}</span>
            </p>
            <p className="mt-0.5 text-[13px] text-slate-500">{[r.email, r.phone].filter(Boolean).join(" · ")}</p>

            <div className="mt-2 rounded-lg bg-amber-50/70 px-3 py-2 text-[13px] text-slate-700 dark:bg-amber-950/20 dark:text-slate-300">
              <p className="font-medium text-amber-800 dark:text-amber-300">{KIND_LABEL[r.match_kind ?? ""] ?? "Needs a check"}</p>
              {snap.candidate && (
                <p className="mt-1">
                  Matches <Link href={`/candidates/${snap.candidate.id}`} className="font-medium text-teal-700 hover:underline">{snap.candidate.name}</Link> ({snap.candidate.email}), added {when(snap.candidate.added)}.
                </p>
              )}
              {(snap.links ?? []).length > 0 && (
                <ul className="mt-1 list-disc pl-5">
                  {(snap.links ?? []).map((l, i) => <li key={i}>On {l.role}{l.client ? ` (${l.client})` : ""}, {l.stage.replace(/_/g, " ")}</li>)}
                </ul>
              )}
              {(snap.partner_history ?? []).length > 0 && (
                <ul className="mt-1 list-disc pl-5">
                  {(snap.partner_history ?? []).map((h, i) => <li key={i}>{h.code}: {h.partner} sent for {h.role ?? "a role"} ({h.outcome.replace(/_/g, " ")}) on {when(h.at)}</li>)}
                </ul>
              )}
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <input value={notes[r.id] ?? ""} onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))} placeholder="Note for the partner (optional)" className="min-w-[220px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[13px] dark:border-slate-700 dark:bg-slate-950" />
              <button onClick={() => decide(r.id, true)} disabled={busy === r.id} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-60">Credit to this partner</button>
              <button onClick={() => decide(r.id, false)} disabled={busy === r.id} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 disabled:opacity-60 dark:border-slate-700 dark:text-slate-400">Decline</button>
            </div>
            {error[r.id] && <p className="mt-1 text-[12px] text-red-600">{error[r.id]}</p>}
          </div>
        );
      })}
    </div>
  );
}

// The full record: every attempt, including the ones that were blocked. Nothing here can be edited or removed.
export function SubmissionRecord({ rows }: { rows: SubmissionRow[] }) {
  if (rows.length === 0) return <div className="rounded-xl border border-slate-200 bg-white px-4 py-6 text-center text-[14px] text-slate-400 dark:border-slate-700 dark:bg-slate-900">Nothing has been submitted yet.</div>;
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
      <table className="w-full text-[14px] tabular-nums">
        <thead className="border-b border-slate-200 bg-slate-50/70 text-[12px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
          <tr>
            <th className="px-3 py-2 text-left">ID</th>
            <th className="px-3 py-2 text-left">Date</th>
            <th className="px-3 py-2 text-left">Partner</th>
            <th className="px-3 py-2 text-left">Candidate</th>
            <th className="px-3 py-2 text-left">Role</th>
            <th className="px-3 py-2 text-left">Result</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map((r) => {
            const o = OUTCOME_LABEL[r.outcome] ?? { text: r.outcome, tone: "bg-slate-100 text-slate-600" };
            return (
              <tr key={r.id} className="align-top">
                <td className="px-3 py-2.5 text-[13px] tabular-nums text-slate-500">{r.code}</td>
                <td className="px-3 py-2.5 whitespace-nowrap text-[13px] text-slate-500">{when(r.created_at)}</td>
                <td className="px-3 py-2.5 text-[13px]">{r.partner_name ?? "-"}{r.agency_name ? <span className="block text-slate-400">{r.agency_name}</span> : null}</td>
                <td className="px-3 py-2.5 text-[13px]"><span className="font-medium text-slate-900 dark:text-slate-100">{r.full_name}</span><span className="block text-slate-400">{r.email}</span></td>
                <td className="px-3 py-2.5 text-[13px]"><Link href={`/mandates/${r.mandate_id}`} className="text-teal-700 hover:underline">{r.role_title}</Link></td>
                <td className="px-3 py-2.5 text-[13px]">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${o.tone}`}>{o.text}</span>
                  {r.match_kind && r.outcome !== "accepted" && <span className="mt-1 block text-slate-400">{KIND_LABEL[r.match_kind] ?? ""}{r.match_snapshot?.original_code ? ` (${r.match_snapshot.original_code})` : ""}</span>}
                  {r.decision_note && <span className="mt-1 block text-slate-500">Note: {r.decision_note}</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
