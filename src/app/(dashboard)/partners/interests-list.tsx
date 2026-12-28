"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export type InterestRow = {
  id: string;
  pitch: string;
  created_at: string;
  mandate_id: string;
  role_title: string;
  full_name: string;
  email: string;
  linkedin_url: string | null;
  partner_status: string; // applied | approved | rejected
};

const when = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

// People who asked for a role from the public partner page. They may not be approved partners yet.
export default function InterestsList({ rows }: { rows: InterestRow[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Record<string, string>>({});

  async function decide(id: string, action: "approve" | "decline") {
    setBusy(id);
    const res = await fetch(`/api/partners/interests/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
    const json = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) return setMsg((m) => ({ ...m, [id]: json.error ?? "Something went wrong." }));
    router.refresh();
  }

  if (rows.length === 0) return <div className="rounded-xl border border-slate-200 bg-white px-4 py-6 text-center text-[14px] text-slate-400 dark:border-slate-700 dark:bg-slate-900">No one has asked for a role from the public page.</div>;
  return (
    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-700 dark:bg-slate-900">
      {rows.map((r) => (
        <div key={r.id} className="p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[14px] text-slate-900 dark:text-slate-100">
                <span className="font-medium">{r.full_name}</span> <span className="text-slate-400">{r.email}</span> wants{" "}
                <Link href={`/mandates/${r.mandate_id}`} className="font-medium text-teal-700 hover:underline">{r.role_title}</Link>
                <span className="ml-2 text-[12px] text-slate-400">{when(r.created_at)}</span>
              </p>
              <p className="mt-1.5 whitespace-pre-wrap text-[13px] text-slate-600 dark:text-slate-400">{r.pitch}</p>
              <p className="mt-1.5 text-[12px] text-slate-500">
                {r.partner_status === "approved" ? "Approved partner" : r.partner_status === "rejected" ? "Declined as a partner" : "Not approved as a partner yet. Approve them under Want to join first."}
                {r.linkedin_url && <> · <a href={r.linkedin_url} target="_blank" rel="noreferrer" className="text-teal-700 hover:underline">LinkedIn</a></>}
              </p>
              {msg[r.id] && <p className="mt-1 text-[12px] text-red-600">{msg[r.id]}</p>}
            </div>
            <div className="flex gap-1.5">
              <button onClick={() => decide(r.id, "approve")} disabled={busy === r.id || r.partner_status !== "approved"} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50">Approve for this role</button>
              <button onClick={() => decide(r.id, "decline")} disabled={busy === r.id} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 disabled:opacity-60 dark:border-slate-700 dark:text-slate-400">Decline</button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
