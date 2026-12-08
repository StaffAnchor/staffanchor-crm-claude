// How a person's details are written on screen. The saved data is not changed.

/** "VIVEK SINGH" or "vivek singh" reads as "Vivek Singh". A name typed in mixed case is left as it is. */
export function tidyName(name: string): string {
  const n = (name ?? "").trim().replace(/\s+/g, " ");
  if (!n || (n !== n.toUpperCase() && n !== n.toLowerCase())) return n;
  return n.toLowerCase().replace(/(^|[\s.'(-])([a-z])/g, (_, before: string, letter: string) => before + letter.toUpperCase());
}

/** "Delhi, Delhi" reads as "Delhi". */
export function tidyPlace(place: string | null | undefined): string | null {
  if (!place) return null;
  const seen = new Set<string>();
  const parts = place
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p && !seen.has(p.toLowerCase()) && seen.add(p.toLowerCase()));
  return parts.join(", ") || null;
}

/** A bare number of days gets its unit. */
export function tidyNotice(notice: string | null | undefined): string | null {
  const n = (notice ?? "").trim();
  if (!n) return null;
  return /^\d+$/.test(n) ? `${n} days` : n;
}

/** Yearly pay under 1 lakh is almost always typed in the wrong unit. */
export const payLooksWrong = (...pay: (number | string | null | undefined)[]) => pay.some((p) => p != null && Number(p) > 0 && Number(p) < 1);
