"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Uninvoiced } from "@/lib/uninvoiced";

// Website payments waiting for their tax invoice. Nothing is made or sent until the button is pressed.
export default function UninvoicedList({ rows }: { rows: Uninvoiced[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function make(r: Uninvoiced) {
    setBusy(r.refId);
    setError(null);
    const res = await fetch("/api/admin/service-invoices/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: r.kind, refId: r.refId }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.ok) {
      setError(j.error ?? "Couldn't make the invoice.");
      setBusy(null);
      return;
    }
    router.refresh();
    setBusy(null);
  }

  if (!rows.length) return null;
  return (
    <section className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/30">
      <h2 className="text-[15px] font-semibold text-amber-900 dark:text-amber-100">
        {rows.length} website payment{rows.length === 1 ? "" : "s"} waiting for a tax invoice
      </h2>
      <p className="text-[12px] text-amber-800 dark:text-amber-200">The invoice is dated the day you make it, and is emailed only when you send it from Analytics.</p>
      <ul className="mt-2 divide-y divide-amber-200 dark:divide-amber-900">
        {rows.map((r) => (
          <li key={r.kind + r.refId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[13px]">
            <span className="text-slate-800 dark:text-slate-200">
              <b>{r.name}</b> · {r.what} · ₹{r.amount.toLocaleString("en-IN")}
              <span className={r.days >= 7 ? "ml-1 font-semibold text-rose-700" : "ml-1 text-slate-500"}>
                paid {r.days === 0 ? "today" : r.days + (r.days === 1 ? " day ago" : " days ago")}
              </span>
            </span>
            <button type="button" disabled={!!busy} onClick={() => void make(r)} className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
              {busy === r.refId ? "Making…" : "Make invoice"}
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="mt-2 text-[12px] text-rose-700">{error}</p>}
    </section>
  );
}
