"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

export default function AgreementForm({ id }: { id: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function accept() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/vendor/agreement/accept", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, name }) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(j.error ?? "Couldn't save your acceptance.");
    router.refresh();
  }

  return (
    <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <label className="flex items-start gap-2 text-[14px] text-slate-700">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1" />
        I have read this agreement and I accept it on behalf of myself and my business.
      </label>
      <label className="mt-3 block text-[13px] font-medium text-slate-700">
        Type your full name
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Your full name" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-[14px] focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500" />
      </label>
      <div className="mt-4 flex items-center gap-3">
        <button type="button" onClick={accept} disabled={busy || !agreed || name.trim().length < 3} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-[14px] font-semibold text-white hover:bg-teal-700 disabled:opacity-50">
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Accept agreement
        </button>
        {error && <span className="text-[13px] text-red-600">{error}</span>}
      </div>
      <p className="mt-3 text-xs text-slate-400">We record your name, the date and time, and the network address you accepted from.</p>
    </div>
  );
}
