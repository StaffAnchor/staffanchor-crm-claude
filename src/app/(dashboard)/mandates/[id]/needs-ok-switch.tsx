"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

// The role's own rule. Only an admin can change it; everyone else sees what it is.
export default function NeedsOkSwitch({ mandateId, on, isAdmin, approver, ok, no, waiting }: { mandateId: string; on: boolean; isAdmin: boolean; approver: string; ok: number; no: number; waiting: number }) {
  const router = useRouter();
  const [value, setValue] = useState(on);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function flip() {
    setBusy(true);
    setError(null);
    const next = !value;
    const { error: err } = await createClient().from("mandates").update({ needs_ok: next }).eq("id", mandateId);
    setBusy(false);
    if (err) return setError(err.message);
    setValue(next);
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
          Needs my OK before sharing
        </button>
      ) : (
        <span className="font-medium">{value ? `This role needs ${approver}'s OK before sharing` : "You can share directly on this role"}</span>
      )}
      {counts && <span className="text-slate-500">{counts}</span>}
      {error && <span className="text-rose-600">{error}</span>}
    </div>
  );
}
