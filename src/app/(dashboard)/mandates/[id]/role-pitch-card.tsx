"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

const call = async (body: unknown) => {
  const res = await fetch("/api/voice/role-pitch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = (await res.json().catch(() => ({}))) as { error?: string; pitch?: string };
  if (!res.ok) throw new Error(j.error ?? "That didn't work.");
  return j;
};

// What the AI recruiter says about this role, right after it names the company: two or three spoken sentences, editable.
export default function RolePitchCard({ mandateId, initialPitch, initialNameCompany, companyName, editable }: { mandateId: string; initialPitch: string; initialNameCompany: boolean; companyName: string | null; editable: boolean }) {
  const [pitch, setPitch] = useState(initialPitch);
  const [saved, setSaved] = useState(initialPitch);
  const [nameCompany, setNameCompany] = useState(initialNameCompany);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function run(key: string, fn: () => Promise<string>) {
    setBusy(key);
    setMsg(null);
    try {
      setMsg({ ok: true, text: await fn() });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "That didn't work." });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <h3 className="text-[16px] font-semibold text-slate-900 dark:text-slate-100">What the AI recruiter says about this role</h3>
      <p className="mt-0.5 text-[13px] text-slate-500">Said right after it names the company, to anyone who says they are open to a change. Two or three short sentences: what the company does, who we want, one hook. Never include the company name or pay.</p>
      <textarea
        value={pitch}
        onChange={(e) => setPitch(e.target.value)}
        disabled={!editable}
        rows={3}
        maxLength={500}
        aria-label="What the AI recruiter says about this role"
        placeholder="Not written yet. It is written from the role's description the first time a call is placed, or press Write it for me."
        className="mt-3 w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-[14px] dark:border-slate-700 dark:bg-slate-800"
      />
      <label className="mt-2 inline-flex items-center gap-2 text-[14px] text-slate-600 dark:text-slate-300">
        <input type="checkbox" checked={nameCompany} disabled={!editable || !companyName} onChange={(e) => setNameCompany(e.target.checked)} className="h-4 w-4 accent-teal-600" />
        Name the company on calls once the person says they are open{companyName ? ` (${companyName})` : ""}
      </label>
      {editable && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => run("gen", async () => { const j = await call({ mandateId, generate: true }); setPitch(j.pitch ?? ""); return "Written. Read it, change anything, then Save."; })}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-[13px] font-semibold"
          >
            {busy === "gen" && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Write it for me
          </button>
          <button
            type="button"
            disabled={busy !== null || (pitch === saved && nameCompany === initialNameCompany)}
            onClick={() => run("save", async () => { await call({ mandateId, pitch, nameCompany }); setSaved(pitch); return "Saved. New calls use this."; })}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-teal-600 px-3 text-[13px] font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
          >
            {busy === "save" && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save
          </button>
          {msg && <span className={`text-[13px] ${msg.ok ? "text-emerald-700" : "text-rose-700"}`} role="status">{msg.text}</span>}
        </div>
      )}
    </section>
  );
}
