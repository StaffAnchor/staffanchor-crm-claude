"use client";

import { useEffect, useRef, useState } from "react";

export type SigningPrefill = { name: string; company: string; address: string; place: string };
export type SavedSignature = { signature: string; source: "drawn" | "uploaded" } | null;
export type SigningValue = {
  name: string; company: string; address: string; designation: string; place: string; signedOn: string;
  signature: string | null; source: "drawn" | "uploaded" | null;
};

export const todayIst = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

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

const field = "mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-[14px]";

/**
 * Everything a partner has to give to sign, with as little typing as possible: details come filled in from their profile
 * and application, today's date is set, and a signature they gave before is reused. They only touch what is missing.
 */
export default function SigningFields({ prefill, saved, onChange }: { prefill: SigningPrefill; saved: SavedSignature; onChange: (v: SigningValue) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const missing = prefill.name.trim().length < 3 || prefill.company.trim().length < 2 || prefill.place.trim().length < 2;
  const [edit, setEdit] = useState(missing);
  const [mode, setMode] = useState<"saved" | "draw" | "upload">(saved ? "saved" : "draw");
  const [inked, setInked] = useState(false);
  const [uploaded, setUploaded] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState(prefill.name);
  const [company, setCompany] = useState(prefill.company);
  const [address, setAddress] = useState(prefill.address);
  const [designation, setDesignation] = useState("");
  const [place, setPlace] = useState(prefill.place);
  const [date, setDate] = useState(todayIst());
  const [drawn, setDrawn] = useState<string | null>(null);

  useEffect(() => {
    const c = canvas.current;
    if (!c || mode !== "draw") return;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.clientWidth * ratio;
    c.height = c.clientHeight * ratio;
    const ctx = c.getContext("2d");
    if (ctx) { ctx.scale(ratio, ratio); ctx.lineWidth = 2.2; ctx.lineCap = "round"; ctx.strokeStyle = "#0f172a"; }
  }, [mode]);

  useEffect(() => {
    let signature: string | null = null;
    let source: "drawn" | "uploaded" | null = null;
    if (mode === "saved" && saved) { signature = saved.signature; source = saved.source; }
    else if (mode === "draw" && inked) { signature = drawn; source = "drawn"; }
    else if (mode === "upload" && uploaded) { signature = uploaded; source = "uploaded"; }
    onChange({ name, company, address, designation, place, signedOn: date, signature, source });
  }, [name, company, address, designation, place, date, mode, saved, inked, drawn, uploaded, onChange]);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => { const r = e.currentTarget.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId); drawing.current = true;
    const ctx = e.currentTarget.getContext("2d"); const p = pos(e); ctx?.beginPath(); ctx?.moveTo(p.x, p.y);
  }
  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    const ctx = e.currentTarget.getContext("2d"); const p = pos(e); ctx?.lineTo(p.x, p.y); ctx?.stroke(); setInked(true);
  }
  function up() { drawing.current = false; if (inked) setDrawn(canvas.current?.toDataURL("image/png") ?? null); }
  function clear() {
    const c = canvas.current; const ctx = c?.getContext("2d");
    if (c && ctx) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, c.width, c.height); ctx.restore(); }
    setInked(false); setDrawn(null);
  }
  async function pick(f: File | undefined) {
    setErr(null);
    if (!f) return;
    if (!f.type.startsWith("image/")) return setErr("Choose a picture of your signature (PNG or JPG).");
    try { setUploaded(await fileToPng(f)); } catch { setErr("That picture could not be read. Try another."); }
  }

  return (
    <div className="space-y-3">
      {!edit ? (
        <div className="rounded-lg bg-slate-50 px-3 py-2.5 text-[14px] text-slate-700">
          <p><span className="font-medium">Signing as</span> {name}{company && company !== name ? `, ${company}` : ""}</p>
          <p className="text-[13px] text-slate-500">{[address, place].filter(Boolean).join(" · ")} · {new Date(date + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</p>
          <button type="button" onClick={() => setEdit(true)} className="mt-1 text-[13px] font-medium text-teal-700 underline">Change these details</button>
        </div>
      ) : (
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
      )}

      <div>
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-medium text-slate-700">Your signature</span>
          <span className="text-[13px]">
            {saved && <><button type="button" onClick={() => setMode("saved")} className={mode === "saved" ? "font-semibold text-teal-700" : "text-slate-500 underline"}>Use my saved one</button><span className="mx-1.5 text-slate-300">|</span></>}
            <button type="button" onClick={() => setMode("draw")} className={mode === "draw" ? "font-semibold text-teal-700" : "text-slate-500 underline"}>Draw it</button>
            <span className="mx-1.5 text-slate-300">|</span>
            <button type="button" onClick={() => setMode("upload")} className={mode === "upload" ? "font-semibold text-teal-700" : "text-slate-500 underline"}>Upload a picture</button>
          </span>
        </div>
        {mode === "saved" && saved && (
          <div className="mt-1 rounded-lg border border-slate-200 bg-slate-50 p-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- the partner's own saved signature */}
            <img src={saved.signature} alt="Your saved signature" className="h-16 object-contain" />
            <p className="mt-1 text-[12px] text-slate-500">The signature you used last time. We keep it so you never have to draw it again.</p>
          </div>
        )}
        {mode === "draw" && (
          <>
            <canvas ref={canvas} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} className="mt-1 h-32 w-full touch-none rounded-lg border border-dashed border-slate-300 bg-slate-50" />
            <button type="button" onClick={clear} className="mt-1 text-[13px] text-slate-500 underline">Clear</button>
          </>
        )}
        {mode === "upload" && (
          <div className="mt-1 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3">
            <input type="file" accept="image/*" onChange={(e) => pick(e.target.files?.[0])} className="text-[13px]" />
            {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the picked file */}
            {uploaded && <img src={uploaded} alt="Your signature" className="mt-2 h-20 object-contain" />}
            <p className="mt-1 text-[12px] text-slate-500">A clear photo or scan of your signature on white paper works best.</p>
            {err && <p className="mt-1 text-[12px] text-rose-700">{err}</p>}
          </div>
        )}
      </div>
    </div>
  );
}

export function signingReady(v: SigningValue | null): v is SigningValue & { signature: string; source: "drawn" | "uploaded" } {
  return !!v && v.name.trim().length >= 3 && v.company.trim().length >= 2 && v.place.trim().length >= 2 && !!v.signedOn && !!v.signature && !!v.source;
}
