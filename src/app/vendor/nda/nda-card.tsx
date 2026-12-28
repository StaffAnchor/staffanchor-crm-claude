"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Download, FileText, Loader2 } from "lucide-react";
import { niceDate } from "@/lib/partner-commission";

export type NdaRow = { id: string; kind: string; title: string; role_title: string | null; signed: boolean; signed_at: string | null; signed_name: string | null; generated: boolean; has_copy: boolean };
export type Prefill = { name: string; company: string; address: string };

const todayIst = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

// Shrinks an uploaded signature picture to a small PNG, so it is light to store and sits cleanly on the page.
async function fileToPng(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("bad image")); i.src = url; });
    const scale = Math.min(1, 700 / img.width);
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.width * scale)); c.height = Math.max(1, Math.round(img.height * scale));
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/png");
  } finally { URL.revokeObjectURL(url); }
}

// Read the NDA, fill in your details, draw or upload your signature, add place and date. The finished NDA is made for you to download.
export default function NdaCard({ row, prefill }: { row: NdaRow; prefill: Prefill }) {
  const router = useRouter();
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [mode, setMode] = useState<"draw" | "upload">("draw");
  const [inked, setInked] = useState(false);
  const [uploaded, setUploaded] = useState<string | null>(null);
  const [name, setName] = useState(prefill.name);
  const [company, setCompany] = useState(prefill.company);
  const [address, setAddress] = useState(prefill.address);
  const [designation, setDesignation] = useState("");
  const [place, setPlace] = useState("");
  const [date, setDate] = useState(todayIst());
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const c = canvas.current;
    if (!c || mode !== "draw") return;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.clientWidth * ratio;
    c.height = c.clientHeight * ratio;
    const ctx = c.getContext("2d");
    if (ctx) { ctx.scale(ratio, ratio); ctx.lineWidth = 2.2; ctx.lineCap = "round"; ctx.strokeStyle = "#0f172a"; }
  }, [row.signed, mode]);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => { const r = e.currentTarget.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId); drawing.current = true;
    const ctx = e.currentTarget.getContext("2d"); const p = pos(e); ctx?.beginPath(); ctx?.moveTo(p.x, p.y);
  }
  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    const ctx = e.currentTarget.getContext("2d"); const p = pos(e); ctx?.lineTo(p.x, p.y); ctx?.stroke(); setInked(true);
  }
  const up = () => { drawing.current = false; };
  function clear() {
    const c = canvas.current; const ctx = c?.getContext("2d");
    if (c && ctx) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, c.width, c.height); ctx.restore(); }
    setInked(false);
  }
  async function pick(f: File | undefined) {
    setError(null);
    if (!f) return;
    if (!f.type.startsWith("image/")) return setError("Choose a picture of your signature (PNG or JPG).");
    try { setUploaded(await fileToPng(f)); } catch { setError("That picture could not be read. Try another."); }
  }

  const hasSignature = mode === "draw" ? inked : !!uploaded;
  const ready = agree && hasSignature && name.trim().length >= 3 && company.trim().length >= 2 && place.trim().length >= 2 && !!date;

  async function sign() {
    const signature = mode === "draw" ? canvas.current?.toDataURL("image/png") : uploaded;
    if (!signature) return;
    setBusy(true); setError(null);
    const res = await fetch("/api/vendor/nda/sign", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ndaId: row.id, name, company, address, designation, place, signedOn: date, signature, source: mode === "draw" ? "drawn" : "uploaded" }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(d.error ?? "Could not sign. Please try again.");
    router.refresh();
  }

  const label = row.kind === "general" ? "StaffAnchor partner NDA" : "NDA for a client";
  const field = "mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-[14px]";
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
          <p className="text-[13px] text-slate-500">StaffAnchor has already signed its part. Fill in yours and add your signature. A finished copy with both signatures is made for you to download, and StaffAnchor keeps one too.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-[13px] font-medium text-slate-700">Your full name
              <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" className={field} />
            </label>
            <label className="text-[13px] font-medium text-slate-700">Company or firm (your own name if you work alone)
              <input value={company} onChange={(e) => setCompany(e.target.value)} className={field} />
            </label>
            <label className="text-[13px] font-medium text-slate-700 sm:col-span-2">Address
              <input value={address} onChange={(e) => setAddress(e.target.value)} autoComplete="street-address" className={field} />
            </label>
            <label className="text-[13px] font-medium text-slate-700">Designation (optional)
              <input value={designation} onChange={(e) => setDesignation(e.target.value)} placeholder="For example: Founder" className={field} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-[13px] font-medium text-slate-700">Place
                <input value={place} onChange={(e) => setPlace(e.target.value)} placeholder="City" className={field} />
              </label>
              <label className="text-[13px] font-medium text-slate-700">Date
                <input type="date" value={date} max={todayIst()} onChange={(e) => setDate(e.target.value)} className={field} />
              </label>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-medium text-slate-700">Your signature</span>
              <span className="text-[13px]">
                <button type="button" onClick={() => setMode("draw")} className={mode === "draw" ? "font-semibold text-teal-700" : "text-slate-500 underline"}>Draw it</button>
                <span className="mx-1.5 text-slate-300">|</span>
                <button type="button" onClick={() => setMode("upload")} className={mode === "upload" ? "font-semibold text-teal-700" : "text-slate-500 underline"}>Upload a picture</button>
              </span>
            </div>
            {mode === "draw" ? (
              <>
                <canvas ref={canvas} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} className="mt-1 h-32 w-full touch-none rounded-lg border border-dashed border-slate-300 bg-slate-50" />
                <button type="button" onClick={clear} className="mt-1 text-[13px] text-slate-500 underline">Clear</button>
              </>
            ) : (
              <div className="mt-1 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3">
                <input type="file" accept="image/*" onChange={(e) => pick(e.target.files?.[0])} className="text-[13px]" />
                {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the picked file */}
                {uploaded && <img src={uploaded} alt="Your signature" className="mt-2 h-20 object-contain" />}
                <p className="mt-1 text-[12px] text-slate-500">A clear photo or scan of your signature on white paper works best.</p>
              </div>
            )}
          </div>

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
