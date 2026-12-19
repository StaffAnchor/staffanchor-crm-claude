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

/** A pay figure worth checking before anyone relies on it: typed in the wrong unit, or expected far below current. */
export function payWarning(current: number | string | null | undefined, expected: number | string | null | undefined): string | null {
  if (payLooksWrong(current, expected)) return "The pay figure looks wrong (under 1 LPA).";
  const now = Number(current ?? 0);
  const want = Number(expected ?? 0);
  return now > 0 && want > 0 && want < now * 0.6 ? `Expected pay (${want} LPA) is far below current pay (${now} LPA).` : null;
}

const BLOCKER_WORDS: Record<string, string> = {
  "Current fixed CTC": "current pay",
  "Expected fixed CTC": "expected pay",
  Resume: "CV",
  "Open to relocation": "relocation",
  "What they sell / domain": "what they sell",
};

/** One thing the database says is still needed before sharing, in a few words. */
export function blockerWord(b: string): string {
  let m: RegExpMatchArray | null;
  if (b.startsWith("A call confirming") || b.startsWith("Recruiter confirmation")) return "a call to confirm details";
  if (b.startsWith("Candidate confirmed interested")) return "interest";
  if ((m = b.match(/^Review of (\d+)/))) return `${m[1]} must-have${m[1] === "1" ? "" : "s"}`;
  if ((m = b.match(/^A short note on (\d+)/))) return `a note on ${m[1]} must-have${m[1] === "1" ? "" : "s"}`;
  if (b.startsWith("This role has no")) return "must-haves on the role";
  return BLOCKER_WORDS[b] ?? b.charAt(0).toLowerCase() + b.slice(1);
}

/** "interest, 5 must-haves and notice period". The call itself is left out: the heading already asks for it. */
export function blockerSummary(blockers: string[]): string | null {
  const rank = (b: string) => (b.startsWith("Candidate confirmed") ? 0 : b.startsWith("Review of") || b.startsWith("A short note") || b.startsWith("This role has no") ? 1 : 2);
  const words = blockers
    .filter((b) => !b.startsWith("A call confirming") && !b.startsWith("Recruiter confirmation"))
    .sort((a, b) => rank(a) - rank(b))
    .map(blockerWord);
  if (!words.length) return null;
  const shown = words.length > 4 ? [...words.slice(0, 3), `${words.length - 3} more`] : words;
  return shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
}

/** A level gap from the fit read, written as a sentence. */
export function plainGap(gap: string): string {
  const m = gap.match(/^A step (above|below): (.+)$/);
  return m ? `Their level (${m[2]}) is a step ${m[1]} this role` : gap.replace(/ \(confirm on call\)$/, "");
}

// The name to call someone by: skips leading initials, so "Y. Vishal Kumar" is Vishal, not Y.
export const callName = (name: string) => name.trim().split(/\s+/).find((w) => w.replace(/\./g, "").length > 1) ?? name.trim();
