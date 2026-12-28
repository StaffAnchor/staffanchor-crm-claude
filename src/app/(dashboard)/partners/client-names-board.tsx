"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { niceDate } from "@/lib/partner-commission";
import { ROW, TABLE, TABLE_WRAP, TBODY, TD, TH, THEAD } from "@/lib/table-style";

export type NdaOverviewRow = { id: string; kind: string; client_id: string | null; client_name: string | null; title: string; active: boolean; created_at: string; signed_count: number; generated: boolean };
export type SignedRow = { nda_id: string; nda_title: string; agency_id: string; agency_name: string | null; signer_name: string; signer_company: string | null; place: string | null; signed_on: string | null; signed_at: string; has_copy: boolean };
export type RevealRow = { mandate_id: string; role_title: string; client_name: string | null; partner_id: string; partner_name: string; agency_name: string | null; agreement_ok: boolean; ndas_needed: number; ndas_signed: number; reveal_status: string };

const STATUS: Record<string, { label: string; cls: string }> = {
  none: { label: "Hidden", cls: "bg-slate-100 text-slate-600" },
  hidden: { label: "Hidden", cls: "bg-slate-100 text-slate-600" },
  awaiting_nda: { label: "Waiting for NDA", cls: "bg-amber-50 text-amber-700" },
  revealed: { label: "Client name shown", cls: "bg-emerald-50 text-emerald-700" },
};

// Who may see which client's name. An NDA is uploaded here, signed by the partner, and only then does Reveal show the name.
export default function ClientNamesBoard({ ndas, rows, clients, signed }: { ndas: NdaOverviewRow[]; rows: RevealRow[]; clients: { id: string; name: string }[]; signed: SignedRow[] }) {
  const router = useRouter();
  const supabase = createClient();
  const [kind, setKind] = useState<"general" | "client">("general");
  const [clientId, setClientId] = useState("");
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function upload() {
    if (!file) return;
    setBusy("upload"); setMsg(null);
    const fd = new FormData();
    fd.set("file", file); fd.set("kind", kind); fd.set("clientId", kind === "client" ? clientId : ""); fd.set("title", title);
    const res = await fetch("/api/partners/nda/upload", { method: "POST", body: fd });
    const d = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) return setMsg({ ok: false, text: d.error ?? "The upload failed." });
    setFile(null); setTitle(""); setMsg({ ok: true, text: "Uploaded. Partners will be asked to sign this version." });
    router.refresh();
  }

  async function createStandard() {
    setBusy("standard"); setMsg(null);
    const res = await fetch("/api/partners/nda/create-standard", { method: "POST" });
    const d = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) return setMsg({ ok: false, text: d.error ?? "Could not set it up." });
    setMsg({ ok: true, text: "The standard partner NDA is now in use. Partners are asked to sign it." });
    router.refresh();
  }

  async function act(r: RevealRow, what: "reveal" | "hide") {
    const key = `${what}:${r.mandate_id}:${r.partner_id}`;
    setBusy(key); setMsg(null);
    const { error } = what === "reveal"
      ? await supabase.rpc("admin_reveal_client", { p_mandate_id: r.mandate_id, p_partner_id: r.partner_id })
      : await supabase.rpc("admin_hide_client", { p_mandate_id: r.mandate_id, p_partner_id: r.partner_id, p_note: null });
    setBusy(null);
    if (error) return setMsg({ ok: false, text: error.message });
    router.refresh();
  }

  const input = "mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800";
  const active = ndas.filter((n) => n.active);
  const hasStandard = ndas.some((n) => n.active && n.generated);

  return (
    <div className="space-y-8">
      <div className="rounded-xl border border-slate-200 bg-white p-4 text-[13px] text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
        <p><span className="font-medium text-slate-900 dark:text-slate-100">How a client name is shown.</span> Partners see &ldquo;Confidential client&rdquo; by default. A partner sees the real name for a role only when they are approved on it, have accepted their agreement, have signed every NDA that applies, and you click Reveal. Every step is logged.</p>
        <p className="mt-1">The standard partner NDA is written in the system: StaffAnchor&apos;s side is already signed with the company stamp, and the partner adds their details, place, date and signature. A finished copy with both signatures is made and kept here. Have your lawyer read it once before you start. You can still upload a client&apos;s own NDA as a PDF.</p>
      </div>

      <section>
        <h2 className="mb-2 text-[15px] font-semibold text-slate-900 dark:text-slate-100">NDA documents ({active.length} in use)</h2>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
          <table className="w-full text-[14px] tabular-nums">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-[12px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
              <tr><th className="px-3 py-2 text-left">NDA</th><th className="px-3 py-2 text-left">For</th><th className="px-3 py-2 text-left">Uploaded</th><th className="px-3 py-2 text-right">Signed by</th><th className="px-3 py-2" /></tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {ndas.map((n) => (
                <tr key={n.id} className={n.active ? "" : "opacity-50"}>
                  <td className="px-3 py-2.5 font-medium text-slate-900 dark:text-slate-100">{n.title}{!n.active && <span className="ml-2 text-xs font-normal text-slate-400">replaced</span>}</td>
                  <td className="px-3 py-2.5 text-[13px] text-slate-600 dark:text-slate-400">{n.kind === "general" ? "Every partner" : n.client_name}</td>
                  <td className="px-3 py-2.5 text-[13px] tabular-nums text-slate-500">{niceDate(n.created_at)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{n.signed_count}</td>
                  <td className="px-3 py-2.5 text-right"><a href={`/api/partners/nda/${n.id}/file`} target="_blank" rel="noreferrer" className="text-[13px] font-medium text-teal-700 hover:underline">{n.generated ? "Read" : "Open"}</a></td>
                </tr>
              ))}
              {ndas.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-400">No NDA uploaded yet. Upload one below. Nothing can be revealed until you do.</td></tr>}
            </tbody>
          </table>
        </div>

        {!hasStandard && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50/60 p-4 dark:border-teal-900 dark:bg-teal-950/30">
            <p className="max-w-xl text-[13px] text-slate-700 dark:text-slate-300">Start with the standard partner NDA. It names StaffAnchor as the company, and the partner fills in their own details when they sign.</p>
            <button onClick={createStandard} disabled={busy === "standard"} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-[13px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
              {busy === "standard" && <Loader2 className="h-4 w-4 animate-spin" />} Use the standard partner NDA
            </button>
          </div>
        )}

        <div className="mt-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
          <p className="text-[14px] font-medium text-slate-900 dark:text-slate-100">Upload an NDA instead (for example one a client gave you)</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <label className="text-[13px] font-medium text-slate-700 dark:text-slate-300">Which NDA
              <select value={kind} onChange={(e) => setKind(e.target.value as "general" | "client")} className={input}>
                <option value="general">General partner NDA (every partner)</option>
                <option value="client">One client&apos;s NDA</option>
              </select>
            </label>
            {kind === "client" && (
              <label className="text-[13px] font-medium text-slate-700 dark:text-slate-300">Client
                <select value={clientId} onChange={(e) => setClientId(e.target.value)} className={input}>
                  <option value="">Choose a client</option>
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
            )}
            <label className="text-[13px] font-medium text-slate-700 dark:text-slate-300">Title
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="For example: StaffAnchor partner NDA, v2" className={input} />
            </label>
            <label className="text-[13px] font-medium text-slate-700 dark:text-slate-300">PDF file (up to 4 MB)
              <input type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className={input} />
            </label>
          </div>
          <p className="mt-2 text-[13px] text-slate-500">Uploading a new one replaces the current one of the same kind. Partners are asked to sign the new version.</p>
          <button onClick={upload} disabled={!file || !title.trim() || (kind === "client" && !clientId) || busy === "upload"} className="mt-3 inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-[13px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
            {busy === "upload" && <Loader2 className="h-4 w-4 animate-spin" />} Upload NDA
          </button>
        </div>
      </section>

      {msg && <p className={`text-[13px] ${msg.ok ? "text-emerald-700" : "text-rose-700"}`}>{msg.text}</p>}

      <section>
        <h2 className="mb-2 text-[15px] font-semibold text-slate-900 dark:text-slate-100">Signed NDAs ({signed.length})</h2>
        <div className={TABLE_WRAP}>
          <table className={TABLE}>
            <thead className={THEAD}><tr><th className={TH}>Partner</th><th className={TH}>Signed by</th><th className={TH}>NDA</th><th className={TH}>Place and date</th><th className={TH} /></tr></thead>
            <tbody className={TBODY}>
              {signed.map((x) => (
                <tr key={`${x.nda_id}:${x.agency_id}`} className={ROW}>
                  <td className={TD}>{x.signer_company || x.agency_name || "-"}</td>
                  <td className={TD}>{x.signer_name}</td>
                  <td className={TD}>{x.nda_title}</td>
                  <td className={`${TD} text-slate-600`}>{[x.place, niceDate(x.signed_on ?? x.signed_at)].filter(Boolean).join(", ")}</td>
                  <td className={`${TD} text-right`}>
                    <a href={`/api/partners/nda/${x.nda_id}/signed?agency=${x.agency_id}&download=1`} className="text-[13px] font-medium text-teal-700 hover:underline">{x.has_copy ? "Download signed copy" : "Download signing record"}</a>
                  </td>
                </tr>
              ))}
              {signed.length === 0 && <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-400">No partner has signed an NDA yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-[15px] font-semibold text-slate-900 dark:text-slate-100">Who can see which client ({rows.length})</h2>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
          <table className="w-full text-[14px] tabular-nums">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-[12px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
              <tr><th className="px-3 py-2 text-left">Role and client</th><th className="px-3 py-2 text-left">Partner</th><th className="px-3 py-2 text-left">Ready?</th><th className="px-3 py-2 text-left">Status</th><th className="px-3 py-2" /></tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((r) => {
                const st = STATUS[r.reveal_status] ?? STATUS.none;
                const k = `${r.mandate_id}:${r.partner_id}`;
                return (
                  <tr key={k} className="align-top hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-3 py-2.5"><p className="font-medium text-slate-900 dark:text-slate-100">{r.role_title}</p><p className="text-[13px] text-slate-500">{r.client_name}</p></td>
                    <td className="px-3 py-2.5 text-[13px] text-slate-600 dark:text-slate-400">{r.partner_name}{r.agency_name && <span className="block text-slate-400">{r.agency_name}</span>}</td>
                    <td className="px-3 py-2.5 text-[13px]">
                      <span className={r.agreement_ok ? "text-emerald-700" : "text-amber-700"}>{r.agreement_ok ? "Agreement accepted" : "Agreement not accepted"}</span>
                      <span className="block text-slate-500">{r.ndas_needed === 0 ? "No NDA uploaded" : `NDAs signed ${r.ndas_signed} of ${r.ndas_needed}`}</span>
                    </td>
                    <td className="px-3 py-2.5"><span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${st.cls}`}>{st.label}</span></td>
                    <td className="px-3 py-2.5 text-right">
                      {(r.reveal_status === "none" || r.reveal_status === "hidden") && (
                        <button onClick={() => act(r, "reveal")} disabled={!!busy || !r.agreement_ok || r.ndas_needed === 0} title={!r.agreement_ok ? "They need to accept the agreement first" : r.ndas_needed === 0 ? "Upload an NDA first" : undefined} className="rounded-lg bg-teal-700 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-teal-800 disabled:opacity-40">
                          {busy === `reveal:${k}` ? "Working…" : "Reveal client"}
                        </button>
                      )}
                      {(r.reveal_status === "revealed" || r.reveal_status === "awaiting_nda") && (
                        <button onClick={() => act(r, "hide")} disabled={!!busy} className="rounded-lg px-3 py-1.5 text-[13px] font-medium text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 dark:text-slate-300 dark:ring-slate-700">
                          {busy === `hide:${k}` ? "Working…" : "Hide again"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">No partner is approved on an open role yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
