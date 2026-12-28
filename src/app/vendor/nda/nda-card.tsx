"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, FileText, Loader2 } from "lucide-react";
import { niceDate } from "@/lib/partner-commission";

export type NdaRow = { id: string; kind: string; title: string; role_title: string | null; signed: boolean; signed_at: string | null; signed_name: string | null };

// Read the NDA, type your name, draw your signature, agree. Works with a mouse or a finger.
export default function NdaCard({ row }: { row: NdaRow }) {
  const router = useRouter();
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [inked, setInked] = useState(false);
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.clientWidth * ratio;
    c.height = c.clientHeight * ratio;
    const ctx = c.getContext("2d");
    if (ctx) { ctx.scale(ratio, ratio); ctx.lineWidth = 2.2; ctx.lineCap = "round"; ctx.strokeStyle = "#0f172a"; }
  }, [row.signed]);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    const ctx = e.currentTarget.getContext("2d"); const p = pos(e);
    ctx?.beginPath(); ctx?.moveTo(p.x, p.y);
  }
  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    const ctx = e.currentTarget.getContext("2d"); const p = pos(e);
    ctx?.lineTo(p.x, p.y); ctx?.stroke(); setInked(true);
  }
  const up = () => { drawing.current = false; };
  function clear() {
    const c = canvas.current; const ctx = c?.getContext("2d");
    if (c && ctx) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, c.width, c.height); ctx.restore(); }
    setInked(false);
  }

  async function sign() {
    if (!canvas.current) return;
    setBusy(true); setError(null);
    const res = await fetch("/api/vendor/nda/sign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ndaId: row.id, name, signature: canvas.current.toDataURL("image/png") }) });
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
        <a href={`/api/vendor/nda/${row.id}/file`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50">
          <FileText className="h-4 w-4" /> Read the NDA
        </a>
      </div>

      {row.signed ? (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-emerald-700">
          <Check className="h-4 w-4" /> Signed by {row.signed_name} on {niceDate(row.signed_at)}
          <a href={`/api/vendor/nda/${row.id}/certificate`} target="_blank" rel="noreferrer" className="font-medium underline">Download the signing record</a>
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          <label className="block text-[13px] font-medium text-slate-700">Your full name
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-[14px]" />
          </label>
          <div>
            <div className="flex items-center justify-between"><span className="text-[13px] font-medium text-slate-700">Draw your signature</span><button type="button" onClick={clear} className="text-[13px] text-slate-500 underline">Clear</button></div>
            <canvas ref={canvas} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} className="mt-1 h-32 w-full touch-none rounded-lg border border-dashed border-slate-300 bg-slate-50" />
          </div>
          <label className="flex items-start gap-2 text-[13px] text-slate-700">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 h-4 w-4 accent-teal-700" />
            I have read this NDA and agree to be bound by it.
          </label>
          {error && <p className="text-[13px] text-rose-700">{error}</p>}
          <button onClick={sign} disabled={busy || !agree || !inked || name.trim().length < 3} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-[14px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Sign the NDA
          </button>
        </div>
      )}
    </div>
  );
}
