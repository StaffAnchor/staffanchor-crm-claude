"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Download, FileText, Loader2 } from "lucide-react";
import { niceDate } from "@/lib/partner-commission";
import SigningFields, { signingReady, type SavedSignature, type SigningPrefill, type SigningValue } from "@/components/signing-fields";

export type NdaRow = { id: string; kind: string; title: string; role_title: string | null; signed: boolean; signed_at: string | null; signed_name: string | null; generated: boolean; has_copy: boolean };
export type Prefill = SigningPrefill;

// Read the NDA, check your details (already filled in), sign, and the finished NDA is made for you to download.
export default function NdaCard({ row, prefill, saved }: { row: NdaRow; prefill: SigningPrefill; saved: SavedSignature }) {
  const router = useRouter();
  const [val, setVal] = useState<SigningValue | null>(null);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = agree && signingReady(val);

  async function sign() {
    if (!signingReady(val)) return;
    setBusy(true); setError(null);
    const res = await fetch("/api/vendor/nda/sign", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ndaId: row.id, name: val.name, company: val.company, address: val.address, designation: val.designation, place: val.place, signedOn: val.signedOn, signature: val.signature, source: val.source }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(d.error ?? "Could not sign. Please try again.");
    router.refresh();
  }

  const label = row.kind === "general" ? "StaffAnchor partner NDA" : "NDA for a client";
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-slate-900">{row.title}</p>
          <p className="text-[13px] text-slate-500">{label}{row.role_title ? ` · for ${row.role_title}` : ""}</p>
        </div>
        {!row.signed && (
          <a href={`/api/vendor/nda/${row.id}/file`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50">
            <FileText className="h-4 w-4" /> Read the NDA
          </a>
        )}
      </div>

      {row.signed ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px] text-emerald-700">
          <span className="inline-flex items-center gap-1.5"><Check className="h-4 w-4" /> Signed by {row.signed_name} on {niceDate(row.signed_at)}</span>
          <a href={`/api/vendor/nda/${row.id}/signed?download=1`} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 font-medium text-white hover:bg-teal-800">
            <Download className="h-4 w-4" /> Download your signed copy
          </a>
          <a href={`/api/vendor/nda/${row.id}/signed`} target="_blank" rel="noreferrer" className="font-medium underline">View</a>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <p className="text-[13px] text-slate-500">StaffAnchor has already signed its part. Check your details, add your signature and sign. A finished copy with both signatures is made for you to download.</p>
          <SigningFields prefill={prefill} saved={saved} onChange={setVal} />
          <label className="flex items-start gap-2 text-[13px] text-slate-700">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 h-4 w-4 accent-teal-700" />
            I have read this NDA and agree to be bound by it.
          </label>
          {error && <p className="text-[13px] text-rose-700">{error}</p>}
          <button onClick={sign} disabled={busy || !ready} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-[14px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Sign and make my copy
          </button>
        </div>
      )}
    </div>
  );
}
