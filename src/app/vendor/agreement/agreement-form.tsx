"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import SigningFields, { signingReady, type SavedSignature, type SigningPrefill, type SigningValue } from "@/components/signing-fields";

// Details are filled in, the signature is reused if there is one, so signing is a tick and a button.
export default function AgreementForm({ id, prefill, saved }: { id: string; prefill: SigningPrefill; saved: SavedSignature }) {
  const router = useRouter();
  const [val, setVal] = useState<SigningValue | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function accept() {
    if (!signingReady(val)) return;
    setBusy(true);
    setError(null);
    const res = await fetch("/api/vendor/agreement/accept", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, name: val.name, company: val.company, address: val.address, designation: val.designation, place: val.place, signedOn: val.signedOn, signature: val.signature, source: val.source }),
    });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(j.error ?? "Couldn't save your signature.");
    router.refresh();
  }

  return (
    <div className="mt-4 space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <SigningFields prefill={prefill} saved={saved} onChange={setVal} />
      <label className="flex items-start gap-2 text-[14px] text-slate-700">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1" />
        I have read this agreement and I accept it on behalf of myself and my business.
      </label>
      <div className="flex items-center gap-3">
        <button type="button" onClick={accept} disabled={busy || !agreed || !signingReady(val)} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-[14px] font-semibold text-white hover:bg-teal-700 disabled:opacity-50">
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Sign the agreement
        </button>
        {error && <span className="text-[13px] text-red-600">{error}</span>}
      </div>
      <p className="text-xs text-slate-400">A finished copy with both signatures is made for you to download. We record the date, time and network address you signed from.</p>
    </div>
  );
}
