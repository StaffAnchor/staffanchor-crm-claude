"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Clock, Loader2, Lock } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export type PayoutView = {
  status: "none" | "submitted" | "verified";
  entity_type?: "individual" | "company";
  legal_name?: string; pan_masked?: string; gstin_masked?: string | null; address?: string;
  account_holder?: string; bank_name?: string; account_masked?: string; ifsc?: string;
  change_pending?: boolean; verified_at?: string | null;
};

const input = "mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-[14px] text-slate-900 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500";
const label = "block text-[13px] font-medium text-slate-700";

export default function PayoutForm({ view }: { view: PayoutView }) {
  const router = useRouter();
  const supabase = createClient();
  const [editing, setEditing] = useState(view.status === "none");
  const [f, setF] = useState({ entity: (view.entity_type ?? "individual") as "individual" | "company", legal: view.legal_name ?? "", pan: "", gstin: "", address: view.address ?? "", holder: view.account_holder ?? "", bank: view.bank_name ?? "", account: "", account2: "", ifsc: view.ifsc ?? "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (f.account.replace(/[\s-]/g, "") !== f.account2.replace(/[\s-]/g, "")) return setError("The two account numbers do not match.");
    setBusy(true);
    const { data, error: err } = await supabase.rpc("partner_save_payout", {
      p_entity_type: f.entity, p_legal_name: f.legal, p_pan: f.pan, p_gstin: f.gstin || null, p_address: f.address,
      p_account_holder: f.holder, p_bank_name: f.bank, p_account_number: f.account, p_ifsc: f.ifsc,
    });
    setBusy(false);
    if (err) return setError(err.message.replace(/^.*?:\s*/, ""));
    setDone(data === "change_requested" ? "Your change was sent to StaffAnchor. Your current details stay in use until it is approved." : "Saved. StaffAnchor will verify your details.");
    setEditing(false);
    router.refresh();
  }

  const row = (k: string, v?: string | null) => v ? <div className="flex justify-between gap-4 border-b border-slate-100 py-2 text-[14px]"><dt className="text-slate-500">{k}</dt><dd className="text-right font-medium text-slate-900">{v}</dd></div> : null;

  return (
    <div className="mt-5 space-y-4">
      {done && <p className="rounded-lg bg-emerald-50 px-4 py-2.5 text-[14px] text-emerald-800 ring-1 ring-emerald-200">{done}</p>}

      {view.status !== "none" && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {view.status === "verified"
              ? <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[13px] font-medium text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" /> Verified</span>
              : <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-[13px] font-medium text-amber-700"><Clock className="h-3.5 w-3.5" /> Waiting for StaffAnchor to verify</span>}
            {view.change_pending && <span className="rounded-full bg-sky-50 px-2.5 py-1 text-[13px] font-medium text-sky-700">A change is waiting for approval</span>}
          </div>
          <dl>
            {row("Type", view.entity_type === "company" ? "Company, LLP or firm" : "Individual or sole proprietor")}
            {row("Legal name", view.legal_name)}
            {row("PAN", view.pan_masked)}
            {row("GSTIN", view.gstin_masked)}
            {row("Address", view.address)}
            {row("Account holder", view.account_holder)}
            {row("Bank", view.bank_name)}
            {row("Account number", view.account_masked)}
            {row("IFSC", view.ifsc)}
          </dl>
          {!editing && (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => { setEditing(true); setDone(null); }} className="rounded-lg border border-slate-300 px-3.5 py-2 text-[14px] font-medium text-slate-700 hover:bg-slate-50">
                {view.status === "verified" ? "Request a change" : "Edit details"}
              </button>
              {view.status === "verified" && <span className="flex items-center gap-1.5 text-[13px] text-slate-500"><Lock className="h-3.5 w-3.5" /> Changes need StaffAnchor&apos;s approval, so commission only ever goes to a verified account.</span>}
            </div>
          )}
        </section>
      )}

      {editing && (
        <form onSubmit={save} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          {view.status !== "none" && <p className="text-[13px] text-slate-500">Enter every field again, including the PAN and account number, which are hidden above.</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={`${label} sm:col-span-2`}>You invoice us as
              <select value={f.entity} onChange={(e) => set("entity", e.target.value)} className={input}>
                <option value="individual">Individual or sole proprietor</option>
                <option value="company">Company, LLP or firm</option>
              </select>
            </label>
            <label className={label}>Legal name (as on PAN)<input value={f.legal} onChange={(e) => set("legal", e.target.value)} className={input} maxLength={150} required /></label>
            <label className={label}>PAN<input value={f.pan} onChange={(e) => set("pan", e.target.value.toUpperCase())} className={`${input} uppercase`} maxLength={10} placeholder="ABCDE1234F" required /></label>
            <label className={label}>GSTIN <span className="font-normal text-slate-400">(only if registered)</span><input value={f.gstin} onChange={(e) => set("gstin", e.target.value.toUpperCase())} className={`${input} uppercase`} maxLength={15} /></label>
            <label className={`${label} sm:col-span-2`}>Address<textarea value={f.address} onChange={(e) => set("address", e.target.value)} rows={2} className={input} maxLength={400} required /></label>
          </div>
          <div className="grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
            <label className={label}>Account holder name<input value={f.holder} onChange={(e) => set("holder", e.target.value)} className={input} maxLength={150} required /></label>
            <label className={label}>Bank name<input value={f.bank} onChange={(e) => set("bank", e.target.value)} className={input} maxLength={100} required /></label>
            <label className={label}>Account number<input value={f.account} onChange={(e) => set("account", e.target.value)} className={input} inputMode="numeric" autoComplete="off" required /></label>
            <label className={label}>Confirm account number<input value={f.account2} onChange={(e) => set("account2", e.target.value)} className={input} inputMode="numeric" autoComplete="off" onPaste={(e) => e.preventDefault()} required /></label>
            <label className={label}>IFSC<input value={f.ifsc} onChange={(e) => set("ifsc", e.target.value.toUpperCase())} className={`${input} uppercase`} maxLength={11} placeholder="HDFC0001234" required /></label>
          </div>
          {error && <p className="text-[13px] text-red-600">{error}</p>}
          <div className="flex items-center gap-3">
            <button type="submit" disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-[14px] font-semibold text-white hover:bg-teal-700 disabled:opacity-60">
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} {view.status === "verified" ? "Send change for approval" : "Save payout details"}
            </button>
            {view.status !== "none" && <button type="button" onClick={() => setEditing(false)} className="text-[14px] text-slate-500 hover:text-slate-800">Cancel</button>}
          </div>
          <p className="text-xs text-slate-400">Your details are stored with restricted access. Only StaffAnchor&apos;s admin can view them, and every view is logged.</p>
        </form>
      )}
    </div>
  );
}
