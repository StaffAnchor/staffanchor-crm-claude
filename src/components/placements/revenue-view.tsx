"use client";

import { useMemo, useState } from "react";
import type { RevenueLine } from "@/lib/revenue";
import { add, emptyTotals, fyLabel, fyStart, groupLines, monthLabel, type GroupBy } from "@/lib/revenue-groups";

// Revenue for any stretch of months, grouped by month, quarter, financial year or client, plus the money still expected.

const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const shortDay = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const STATUS: Record<RevenueLine["status"], { label: string; cls: string }> = {
  collected: { label: "Collected", cls: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200" },
  awaiting: { label: "Awaiting payment", cls: "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200" },
  to_bill: { label: "To invoice", cls: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200" },
  imported: { label: "Before CRM", cls: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" },
};

const card = "rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900";
const field = "h-9 rounded-lg border border-slate-300 bg-white px-2 text-[13px] dark:border-slate-600 dark:bg-slate-900";
const chip = (on: boolean) => "rounded-full border px-3 py-1.5 text-[13px] font-medium " + (on ? "border-teal-600 bg-teal-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-teal-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200");
const th = "px-3 py-2 text-left text-[12px] font-medium text-slate-500";

function download(name: string, rows: (string | number | null)[][]) {
  // A leading quote stops a spreadsheet from running a name that starts like a formula.
  const cell = (v: string | number | null) => {
    const t = v == null ? "" : String(v);
    return '"' + (typeof v === "string" && /^[=+\-@]/.test(t) ? "'" + t : t).replace(/"/g, '""') + '"';
  };
  const url = URL.createObjectURL(new Blob(["﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export default function RevenueView({ lines, today }: { lines: RevenueLine[]; today: string }) {
  const thisMonth = today.slice(0, 7);
  const months = useMemo(() => [...new Set([thisMonth, ...lines.flatMap((l) => (l.billedOn ? [l.billedOn.slice(0, 7)] : []))])].sort(), [lines, thisMonth]);
  const first = months[0];
  const last = months[months.length - 1];
  const [from, setFrom] = useState(first);
  const [to, setTo] = useState(last);
  const [by, setBy] = useState<GroupBy>("month");
  const [withGst, setWithGst] = useState(false);

  const fy = fyStart(today);
  const presets = [
    { label: "All time", from: first, to: last },
    { label: fyLabel(fy) + " (this year)", from: fy + "-04", to: fy + 1 + "-03" },
    { label: fyLabel(fy - 1), from: fy - 1 + "-04", to: fy + "-03" },
    { label: "This month", from: thisMonth, to: thisMonth },
  ];

  const inPeriod = useMemo(() => lines.filter((l) => l.status !== "to_bill" && l.billedOn && l.billedOn.slice(0, 7) >= from && l.billedOn.slice(0, 7) <= to), [lines, from, to]);
  const totals = useMemo(() => inPeriod.reduce((t, l) => add(t, l, withGst), emptyTotals()), [inPeriod, withGst]);
  const groups = useMemo(() => groupLines(inPeriod, by, withGst), [inPeriod, by, withGst]);
  const max = Math.max(1, ...groups.map((g) => g.billed));
  const amount = (l: RevenueLine) => l.net + (withGst ? l.gst : 0);

  // Money still to come in does not depend on the period picked above.
  const expected = useMemo(() => lines.filter((l) => l.status === "to_bill" || l.status === "awaiting").sort((a, b) => (a.payOn ?? "9999").localeCompare(b.payOn ?? "9999")), [lines]);
  const expectedTotal = expected.reduce((s, l) => s + l.net + l.gst, 0);
  const lateTotal = expected.filter((l) => l.payOn && l.payOn < today).reduce((s, l) => s + l.net + l.gst, 0);
  const expectedByMonth = useMemo(() => {
    const map = new Map<string, { label: string; count: number; amount: number }>();
    for (const l of expected) {
      const late = !!l.payOn && l.payOn < today;
      const key = late ? "0" : l.payOn ? l.payOn.slice(0, 7) : "9";
      const row = map.get(key) ?? { label: late ? "Overdue now" : l.payOn ? monthLabel(l.payOn) : "No date yet", count: 0, amount: 0 };
      row.count += 1;
      row.amount += l.net + l.gst;
      map.set(key, row);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map((e) => e[1]);
  }, [expected, today]);

  const periodName = from === to ? monthLabel(from) : monthLabel(from) + " to " + monthLabel(to);
  const kpi = (label: string, value: number, sub: string, tone = "text-slate-900 dark:text-slate-100") => (
    <div className={card + " p-4"}>
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <p className={"mt-1 text-[22px] font-bold tabular-nums " + tone}>{inr(value)}</p>
      <p className="text-[12px] text-slate-500">{sub}</p>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        {presets.map((p) => (
          <button key={p.label} type="button" className={chip(from === p.from && to === p.to)} onClick={() => { setFrom(p.from); setTo(p.to); }}>
            {p.label}
          </button>
        ))}
        <span className="ml-2 text-[13px] text-slate-500">From</span>
        <select value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }} aria-label="From month" className={field}>
          {!months.includes(from) && <option value={from}>{monthLabel(from)}</option>}
          {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </select>
        <span className="text-[13px] text-slate-500">to</span>
        <select value={to} onChange={(e) => { setTo(e.target.value); if (e.target.value < from) setFrom(e.target.value); }} aria-label="To month" className={field}>
          {!months.includes(to) && <option value={to}>{monthLabel(to)}</option>}
          {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </select>
        <span className="flex-1" />
        <button type="button" className={chip(!withGst)} onClick={() => setWithGst(false)}>Before GST</button>
        <button type="button" className={chip(withGst)} onClick={() => setWithGst(true)}>With GST</button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {kpi("Billed", totals.billed, totals.count + " item" + (totals.count === 1 ? "" : "s") + " · " + periodName)}
        {kpi("Collected", totals.collected, "payment recorded in the CRM", "text-emerald-700 dark:text-emerald-300")}
        {kpi("Billed before the CRM", totals.imported, "payment not recorded here")}
        {kpi("Awaiting payment", totals.awaiting, "invoiced in this period", "text-amber-700 dark:text-amber-300")}
        {kpi("Expected, all open fees", expectedTotal, expected.length + " fee" + (expected.length === 1 ? "" : "s") + ", with GST" + (lateTotal ? " · " + inr(lateTotal) + " overdue" : ""), "text-teal-700 dark:text-teal-300")}
      </div>

      <section className={card + " overflow-x-auto"}>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
          <h2 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">Revenue, {withGst ? "with GST" : "before GST"}</h2>
          <div className="flex flex-wrap gap-1.5">
            {(["month", "quarter", "fy", "client"] as GroupBy[]).map((g) => (
              <button key={g} type="button" className={chip(by === g)} onClick={() => setBy(g)}>
                {g === "month" ? "By month" : g === "quarter" ? "By quarter" : g === "fy" ? "By financial year" : "By client"}
              </button>
            ))}
            <button
              type="button"
              disabled={!groups.length}
              className={chip(false)}
              onClick={() => download("StaffAnchor revenue by " + by + " " + periodName + ".csv", [["Group", "Items", "Billed", "Collected", "Billed before CRM", "Awaiting payment", "Amounts"], ...groups.map((g) => [g.label, g.count, Math.round(g.billed), Math.round(g.collected), Math.round(g.imported), Math.round(g.awaiting), withGst ? "with GST" : "before GST"])])}
            >
              Download CSV
            </button>
          </div>
        </div>
        <table className="mt-2 w-full text-[13px] tabular-nums">
          <thead>
            <tr>
              <th className={th}>{by === "client" ? "Client" : "Period"}</th>
              <th className={th + " w-1/3"} />
              <th className={th + " text-right"}>Billed</th>
              <th className={th + " text-right"}>Collected</th>
              <th className={th + " text-right"}>Before CRM</th>
              <th className={th + " text-right"}>Awaiting</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {groups.map((g) => (
              <tr key={g.label}>
                <td className="px-3 py-2 font-medium text-slate-800 dark:text-slate-200">{g.label}</td>
                <td className="px-3 py-2">
                  <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" style={{ width: Math.max(2, (g.billed / max) * 100) + "%" }}>
                    <span className="bg-emerald-500" style={{ width: (g.collected / (g.billed || 1)) * 100 + "%" }} />
                    <span className="bg-slate-400" style={{ width: (g.imported / (g.billed || 1)) * 100 + "%" }} />
                    <span className="bg-amber-400" style={{ width: (g.awaiting / (g.billed || 1)) * 100 + "%" }} />
                  </div>
                </td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">{inr(g.billed)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{g.collected ? inr(g.collected) : "—"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{g.imported ? inr(g.imported) : "—"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{g.awaiting ? inr(g.awaiting) : "—"}</td>
              </tr>
            ))}
            {groups.length === 0 && (
              <tr><td colSpan={6} className="px-3 py-6 text-center text-slate-400">Nothing billed in this period.</td></tr>
            )}
          </tbody>
        </table>
      </section>

      <section className={card + " overflow-x-auto"}>
        <div className="px-4 pt-4">
          <h2 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">Expected payments</h2>
          <p className="text-[12px] text-slate-500">Dates are estimates: billed within 45 days of joining (or on the fee&apos;s later milestone), paid 15 days after the invoice. Amounts include GST, before any TDS the client deducts.</p>
          {expectedByMonth.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {expectedByMonth.map((m) => (
                <span key={m.label} className={"rounded-lg border px-3 py-1.5 text-[13px] " + (m.label === "Overdue now" ? "border-rose-300 text-rose-700" : "border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-200")}>
                  {m.label}: <b className="tabular-nums">{inr(m.amount)}</b> <span className="text-slate-500">({m.count})</span>
                </span>
              ))}
            </div>
          )}
        </div>
        <table className="mt-2 w-full text-[13px] tabular-nums">
          <thead>
            <tr>
              <th className={th}>Client and person</th>
              <th className={th}>Joined</th>
              <th className={th}>Where it is</th>
              <th className={th}>Money expected by</th>
              <th className={th + " text-right"}>Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {expected.map((l) => {
              const late = !!l.payOn && l.payOn < today;
              return (
                <tr key={l.key}>
                  <td className="px-3 py-2">
                    <p className="font-medium text-slate-800 dark:text-slate-200">{l.client}</p>
                    <p className="text-[12px] text-slate-500">{l.detail}</p>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">{l.joinedOn ? shortDay(l.joinedOn) : "—"}</td>
                  <td className="px-3 py-2">
                    <span className={"rounded-full px-2 py-0.5 text-[12px] font-medium " + STATUS[l.status].cls}>{STATUS[l.status].label}</span>
                    {l.status === "to_bill" && l.billOn && <span className="ml-1.5 text-[12px] text-slate-500">{l.milestone ? "invoice on or after " : "invoice by "}{shortDay(l.billOn)}</span>}
                    {l.status === "awaiting" && l.invoiceNo && <span className="ml-1.5 text-[12px] text-slate-500">{l.invoiceNo}</span>}
                  </td>
                  <td className={"whitespace-nowrap px-3 py-2 " + (late ? "font-semibold text-rose-700" : "")}>{l.payOn ? shortDay(l.payOn) + (late ? " (overdue)" : "") : "No date yet"}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{inr(l.net + l.gst)}</td>
                </tr>
              );
            })}
            {expected.length === 0 && (
              <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-400">Nothing is waiting to come in.</td></tr>
            )}
          </tbody>
        </table>
        <p className="px-4 py-3 text-[12px] text-slate-500">Mark invoices and payments on the <a href="/placements" className="font-medium text-teal-700 hover:underline dark:text-teal-300">Tracker</a>.</p>
      </section>

      <section className={card + " overflow-x-auto"}>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
          <h2 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">Every item billed, {periodName}</h2>
          <button
            type="button"
            disabled={!inPeriod.length}
            className={chip(false)}
            onClick={() => download("StaffAnchor revenue items " + periodName + ".csv", [["Billed on", "Invoice number", "Client", "Details", "Source", "Status", "Paid on", "Before GST", "GST", "With GST"], ...inPeriod.map((l) => [l.billedOn, l.invoiceNo, l.client, l.detail, l.source, STATUS[l.status].label, l.paidOn, l.net, l.gst, Math.round((l.net + l.gst) * 100) / 100])])}
          >
            Download CSV
          </button>
        </div>
        <table className="mt-2 w-full text-[13px] tabular-nums">
          <thead>
            <tr>
              <th className={th}>Billed on</th>
              <th className={th}>Invoice</th>
              <th className={th}>Client and details</th>
              <th className={th}>Status</th>
              <th className={th + " text-right"}>{withGst ? "With GST" : "Before GST"}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {inPeriod.map((l) => (
              <tr key={l.key}>
                <td className="whitespace-nowrap px-3 py-2">{l.billedOn ? shortDay(l.billedOn) : "—"}</td>
                <td className="whitespace-nowrap px-3 py-2">{l.invoiceNo ?? "—"}</td>
                <td className="px-3 py-2">
                  <p className="font-medium text-slate-800 dark:text-slate-200">{l.client}</p>
                  <p className="text-[12px] text-slate-500">{l.detail}</p>
                </td>
                <td className="px-3 py-2"><span className={"rounded-full px-2 py-0.5 text-[12px] font-medium " + STATUS[l.status].cls}>{STATUS[l.status].label}</span></td>
                <td className="px-3 py-2 text-right tabular-nums">{inr(amount(l))}</td>
              </tr>
            ))}
            {inPeriod.length === 0 && (
              <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-400">Nothing billed in this period.</td></tr>
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}
