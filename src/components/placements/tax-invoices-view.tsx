"use client";

import { useMemo, useState } from "react";
import { Download, FileText } from "lucide-react";
import { makeZip } from "@/lib/zip";
import type { TaxInvoice } from "@/lib/tax-invoices";

// Tax invoices by month or between two dates, to download one by one, as a ZIP, or as a list for the CA.

const monthName = (ym: string) => new Date(ym + "-01T00:00:00Z").toLocaleDateString("en-IN", { timeZone: "UTC", month: "long", year: "numeric" });
const shortDay = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const inr = (n: number | null) => (n == null ? "—" : "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 }));
const safe = (t: string) => t.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim();
const fileName = (r: TaxInvoice) => safe("Tax Invoice " + r.number + " - " + r.customer) + ".pdf";
/** Financial year starts in April. */
const fyOf = (d: string) => {
  const y = Number(d.slice(0, 4));
  const start = Number(d.slice(5, 7)) >= 4 ? y : y - 1;
  return start + "-" + String(start + 1).slice(2);
};

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function csv(rows: TaxInvoice[]): string {
  // A leading quote stops a spreadsheet from running a name that starts like a formula.
  const cell = (v: string | number | null) => {
    const t = v == null ? "" : String(v);
    return '"' + (typeof v === "string" && /^[=+\-@]/.test(t) ? "'" + t : t).replace(/"/g, '""') + '"';
  };
  const head = ["Invoice number", "Invoice date", "Customer", "For", "Source", "Taxable amount", "GST", "Total", "Note", "PDF file"];
  const body = [...rows].reverse().map((r) => [r.number, r.date, r.customer, r.detail, r.source, r.taxable, r.gst, r.total, r.note, r.path ? fileName(r) : "No file"]);
  // The first character tells Excel the file is UTF-8.
  return "﻿" + [head, ...body].map((line) => line.map(cell).join(",")).join("\r\n") + "\r\n";
}

export default function TaxInvoicesView({ rows, missing }: { rows: TaxInvoice[]; missing: string[] }) {
  const [period, setPeriod] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const months = useMemo(() => [...new Set(rows.flatMap((r) => (r.date ? [r.date.slice(0, 7)] : [])))].sort().reverse(), [rows]);
  const years = useMemo(() => [...new Set(rows.flatMap((r) => (r.date ? [fyOf(r.date)] : [])))].sort().reverse(), [rows]);

  const shown = useMemo(
    () =>
      rows.filter((r) => {
        if (period === "all") return true;
        if (period === "range") return !!r.date && (!from || r.date >= from) && (!to || r.date <= to);
        if (period.startsWith("fy:")) return !!r.date && fyOf(r.date) === period.slice(3);
        return r.date?.slice(0, 7) === period;
      }),
    [rows, period, from, to]
  );

  const sum = (k: "taxable" | "gst" | "total") => Math.round(shown.reduce((n, r) => n + (r[k] ?? 0), 0) * 100) / 100;
  const label = period === "all" ? "all" : period === "range" ? (from || "start") + " to " + (to || "today") : period.startsWith("fy:") ? "FY " + period.slice(3) : monthName(period);

  async function links(keys: string[]): Promise<Map<string, string>> {
    const res = await fetch("/api/admin/tax-invoices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ keys }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.ok) throw new Error(j.error ?? "Couldn't get the files.");
    return new Map((j.files as { key: string; url: string | null }[]).flatMap((f) => (f.url ? [[f.key, f.url] as const] : [])));
  }

  async function pdf(url: string): Promise<Uint8Array> {
    const res = await fetch(url);
    if (!res.ok) throw new Error("A file could not be downloaded.");
    return new Uint8Array(await res.arrayBuffer());
  }

  async function one(r: TaxInvoice) {
    setBusy(r.key);
    setError(null);
    try {
      const url = (await links([r.key])).get(r.key);
      if (!url) throw new Error("The file could not be opened.");
      save(new Blob([(await pdf(url)) as BlobPart], { type: "application/pdf" }), fileName(r));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Download failed.");
    }
    setBusy(null);
  }

  // One folder per month, plus the list. If any file fails the whole download stops, so the CA never gets a short set.
  async function zip() {
    const withFile = shown.filter((r) => r.path);
    setBusy("zip");
    setError(null);
    try {
      const urls = await links(withFile.map((r) => r.key));
      const files: { name: string; data: Uint8Array }[] = [];
      const used = new Set<string>();
      for (const [i, r] of withFile.entries()) {
        setBusy("zip:" + (i + 1) + "/" + withFile.length);
        const url = urls.get(r.key);
        if (!url) throw new Error("The file for " + r.number + " could not be opened.");
        let name = (r.date?.slice(0, 7) ?? "no date") + "/" + fileName(r);
        for (let n = 2; used.has(name); n++) name = name.replace(/( \(\d+\))?\.pdf$/, " (" + n + ").pdf");
        used.add(name);
        files.push({ name, data: await pdf(url) });
      }
      files.push({ name: "invoice list.csv", data: new TextEncoder().encode(csv(shown)) });
      save(new Blob([makeZip(files) as BlobPart], { type: "application/zip" }), safe("StaffAnchor tax invoices " + label) + ".zip");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Download failed.");
    }
    setBusy(null);
  }

  const field = "h-9 rounded-lg border border-slate-300 bg-white px-2 text-[13px] dark:border-slate-600 dark:bg-slate-900";
  const noFile = shown.filter((r) => !r.path).length;
  const pdfs = shown.length - noFile;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <select value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Period" className={field}>
          <option value="all">All dates</option>
          <optgroup label="Month">
            {months.map((m) => (
              <option key={m} value={m}>{monthName(m)}</option>
            ))}
          </optgroup>
          <optgroup label="Financial year">
            {years.map((y) => (
              <option key={y} value={"fy:" + y}>FY {y}</option>
            ))}
          </optgroup>
          <option value="range">Between two dates…</option>
        </select>
        {period === "range" && (
          <>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" className={field} />
            <span className="text-[13px] text-slate-500">to</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" className={field} />
          </>
        )}
        <span className="flex-1" />
        <button type="button" disabled={!!busy || pdfs === 0} onClick={() => void zip()} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 text-[13px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
          <Download className="h-4 w-4" />
          {busy?.startsWith("zip") ? "Preparing " + (busy.split(":")[1] ?? "") + "…" : "Download " + pdfs + (pdfs === 1 ? " PDF (ZIP)" : " PDFs (ZIP)")}
        </button>
        <button
          type="button"
          disabled={!shown.length}
          onClick={() => save(new Blob([csv(shown)], { type: "text/csv;charset=utf-8" }), safe("StaffAnchor invoice list " + label) + ".csv")}
          className="inline-flex h-9 items-center rounded-lg border border-slate-300 px-3 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200"
        >
          List (CSV)
        </button>
      </div>

      <p className="mb-3 text-[13px] text-slate-600 dark:text-slate-300">
        {shown.length} tax invoice{shown.length === 1 ? "" : "s"} · taxable {inr(sum("taxable"))} · GST {inr(sum("gst"))} · total {inr(sum("total"))}
        {noFile ? " · " + noFile + " without a PDF" : ""}
      </p>
      {missing.length > 0 && (
        <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
          Numbers with no invoice on record: {missing.join(", ")}. Check these before sending to your CA.
        </p>
      )}
      {error && <p className="mb-3 text-[13px] text-rose-700">{error}</p>}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
        <table className="w-full text-[13px] tabular-nums">
          <thead className="bg-slate-50 text-left text-[12px] text-slate-500 dark:bg-slate-800/50 font-medium">
            <tr>
              <th className="px-3 py-2">Date</th>
              <th className="px-3 py-2">Number</th>
              <th className="px-3 py-2">Customer</th>
              <th className="px-3 py-2 text-right">Taxable</th>
              <th className="px-3 py-2 text-right">GST</th>
              <th className="px-3 py-2 text-right">Total</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {shown.map((r) => (
              <tr key={r.key} className="align-top">
                <td className="whitespace-nowrap px-3 py-2.5">{r.date ? shortDay(r.date) : "No date"}</td>
                <td className="whitespace-nowrap px-3 py-2.5 font-medium text-slate-900 dark:text-slate-100">{r.number}</td>
                <td className="px-3 py-2.5">
                  <p className="text-slate-800 dark:text-slate-200">{r.customer}</p>
                  <p className="text-[12px] text-slate-500">{r.detail}</p>
                  {r.note && <p className="text-[12px] text-amber-700">{r.note}</p>}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">{inr(r.taxable)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{inr(r.gst)}</td>
                <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{inr(r.total)}</td>
                <td className="px-3 py-2.5 text-right">
                  {r.path ? (
                    <button type="button" disabled={!!busy} onClick={() => void one(r)} className="inline-flex items-center gap-1 rounded-lg border border-teal-600/40 px-2.5 py-1 font-semibold text-teal-700 hover:bg-teal-50 disabled:opacity-50 dark:text-teal-300">
                      <FileText className="h-3.5 w-3.5" /> {busy === r.key ? "…" : "PDF"}
                    </button>
                  ) : (
                    <span className="text-[12px] text-slate-400">No file</span>
                  )}
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-slate-400">No tax invoices in this period.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
