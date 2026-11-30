// Grouping and adding up revenue lines. Plain functions, so they can be tested on their own.

export type GroupBy = "month" | "quarter" | "fy" | "client";

export type Summable = { client: string; billedOn: string | null; net: number; gst: number; status: "collected" | "awaiting" | "to_bill" | "imported" };

/** The financial year starts in April. */
export const fyStart = (day: string) => (Number(day.slice(5, 7)) >= 4 ? Number(day.slice(0, 4)) : Number(day.slice(0, 4)) - 1);
export const fyLabel = (start: number) => "FY " + start + "-" + String(start + 1).slice(2);
export const quarterOf = (day: string) => Math.floor(((Number(day.slice(5, 7)) + 8) % 12) / 3) + 1;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthLabel = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1] + " " + ym.slice(0, 4);

export function groupKey(line: Summable, by: GroupBy): { sort: string; label: string } {
  if (by === "client") return { sort: line.client.toLowerCase(), label: line.client };
  const day = line.billedOn ?? "";
  if (by === "month") return { sort: day.slice(0, 7), label: monthLabel(day) };
  const start = fyStart(day);
  if (by === "fy") return { sort: String(start), label: fyLabel(start) };
  const q = quarterOf(day);
  return { sort: start + "-" + q, label: "Q" + q + " " + fyLabel(start) };
}

export type Totals = { count: number; billed: number; gst: number; collected: number; awaiting: number; imported: number };

export const emptyTotals = (): Totals => ({ count: 0, billed: 0, gst: 0, collected: 0, awaiting: 0, imported: 0 });

/** Adds a billed line. A fee not yet invoiced is not revenue billed, so it is skipped. */
export function add(t: Totals, line: Summable, withGst: boolean): Totals {
  if (line.status === "to_bill") return t;
  const amount = line.net + (withGst ? line.gst : 0);
  t.count += 1;
  t.billed += amount;
  t.gst += line.gst;
  if (line.status === "collected") t.collected += amount;
  else if (line.status === "awaiting") t.awaiting += amount;
  else t.imported += amount;
  return t;
}

export function groupLines(lines: Summable[], by: GroupBy, withGst: boolean): (Totals & { label: string })[] {
  const map = new Map<string, Totals & { label: string }>();
  for (const line of lines) {
    if (line.status === "to_bill" || !line.billedOn) continue;
    const k = groupKey(line, by);
    const row = map.get(k.sort) ?? { ...emptyTotals(), label: k.label };
    add(row, line, withGst);
    map.set(k.sort, row);
  }
  const entries = [...map.entries()];
  entries.sort((a, b) => (by === "client" ? b[1].billed - a[1].billed : b[0].localeCompare(a[0])));
  return entries.map((e) => e[1]);
}
