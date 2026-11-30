/** Invoice numbers that should exist in a series but have no record: a CA will ask about these. */
export function missingNumbers(rows: { number: string }[]): string[] {
  const series = new Map<string, Set<number>>();
  for (const r of rows) {
    const m = r.number.match(/^(.*?)(\d+)$/);
    if (!m) continue;
    const set = series.get(m[1]) ?? new Set<number>();
    set.add(Number(m[2]));
    series.set(m[1], set);
  }
  const out: string[] = [];
  for (const [prefix, set] of series) {
    const last = Math.max(...set);
    for (let n = 1; n < last && out.length < 20; n++) {
      if (!set.has(n)) out.push(prefix ? prefix + String(n).padStart(3, "0") : n + " (earlier series)");
    }
  }
  return out;
}
