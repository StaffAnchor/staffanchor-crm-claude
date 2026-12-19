"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { Reviewer } from "@/lib/needs-ok";

// The role's own rule. Only an admin can change it; everyone else sees what it is.
export default function NeedsOkSwitch({ mandateId, on, isAdmin, reviewers, reviewerId, ok, no, waiting, unsent }: { mandateId: string; on: boolean; isAdmin: boolean; reviewers: Reviewer[]; reviewerId: string | null; ok: number; no: number; waiting: number; unsent: number }) {
  const router = useRouter();
  const [value, setValue] = useState(on);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offer, setOffer] = useState(false);

  const reviewer = reviewers.find((r) => r.id === reviewerId) ?? reviewers[0];
  const approver = reviewer?.name ?? "your admin";

  async function assign(id: string) {
    setError(null);
    const { error: err } = await createClient().from("mandates").update({ ok_reviewer: id }).eq("id", mandateId);
    if (err) return setError(err.message);
    router.refresh();
  }

  async function sendShortlisted() {
    setBusy(true);
    setError(null);
    const { error: err } = await createClient().rpc("role_send_shortlisted", { p_mandate: mandateId });
    setBusy(false);
    if (err) return setError(err.message);
    setOffer(false);
    router.refresh();
  }

  async function flip() {
    setBusy(true);
    setError(null);
    const next = !value;
    const { error: err } = await createClient().from("mandates").update({ needs_ok: next }).eq("id", mandateId);
    setBusy(false);
    if (err) return setError(err.message);
    setValue(next);
    setOffer(next && unsent > 0);
    router.refresh();
  }

  const counts = [ok + no > 0 ? `${ok + no} reviewed: ${ok} OK, ${no} No` : null, waiting > 0 ? `${waiting} waiting` : null].filter(Boolean).join(" · ");
  if (!isAdmin && !value && !counts) return null;
  return (
    <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-slate-600 dark:text-slate-300">
      {isAdmin ? (
        <button type="button" role="switch" aria-checked={value} disabled={busy} onClick={() => void flip()} className="inline-flex items-center gap-2 font-medium disabled:opacity-60">
          <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${value ? "bg-teal-600" : "bg-slate-300 dark:bg-slate-600"}`}>
            <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${value ? "left-[18px]" : "left-0.5"}`} />
          </span>
          Needs review before sharing
        </button>
      ) : (
        <span className="font-medium">{value ? `This role needs ${approver}'s OK before sharing` : "You can share directly on this role"}</span>
      )}
      {isAdmin && value && reviewers.length > 1 && (
        <label className="inline-flex items-center gap-1.5">
          Reviewer
          <select value={reviewer?.id} onChange={(e) => void assign(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1 dark:border-slate-600 dark:bg-slate-900">
            {reviewers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>
      )}
      {offer && (
        <span className="inline-flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-2 py-1 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          Also review the {unsent} already shortlisted?
          <button type="button" disabled={busy} onClick={() => void sendShortlisted()} className="font-semibold underline">Yes, add them</button>
          <button type="button" onClick={() => setOffer(false)} className="underline">No</button>
        </span>
      )}
      {counts && <span className="text-slate-500">{counts}</span>}
      {error && <span className="text-rose-600">{error}</span>}
    </div>
  );
}
