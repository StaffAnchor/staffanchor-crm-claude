// Turns a person's job entries into the stays shown on the career strip. A stay is one run at one company, so two roles
// back to back at the same company (a promotion, a move to another team) are one stay, while leaving a company and later
// coming back to it counts as two. Months are counted as year*12+month, end of a stay is exclusive.
export type JobEntry = { title?: string | null; company?: string | null; start_month?: string | null; end_month?: string | null };
export type Stay = { company: string; titles: string[]; from: number; to: number; present: boolean; roles: number };

/** Two roles at one company count as one stay when the second starts within this many months of the first ending. */
const SAME_COMPANY_GAP = 2;
export const SHORT_STAY_MONTHS = 12;

const idx = (m: string | null | undefined): number | null => {
  const hit = /^(\d{4})-(\d{1,2})/.exec(String(m ?? ""));
  if (!hit) return null;
  const mo = Number(hit[2]);
  return mo >= 1 && mo <= 12 ? Number(hit[1]) * 12 + (mo - 1) : null;
};

/** "Unacademy Pvt. Ltd." and "UNACADEMY" are the same company. */
export const companyKey = (name: string | null | undefined): string =>
  String(name ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\b(pvt|private|ltd|limited|inc|llp|llc|corp|corporation|co|india|the)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function staysOf(profile: unknown, resume: unknown, now: number): Stay[] {
  const list = (v: unknown) => (Array.isArray(v) ? (v as JobEntry[]) : []);
  const own = list(profile).filter((e) => idx(e.start_month) !== null);
  const raw = own.length ? own : list(resume);

  const roles = raw
    .map((e) => {
      const from = idx(e.start_month);
      if (from === null || from > now) return null;
      const ended = idx(e.end_month);
      const present = ended === null;
      const to = present ? now + 1 : Math.max(ended + 1, from + 1);
      return { title: (e.title ?? "").trim(), company: (e.company ?? "").trim(), from, to: Math.min(to, now + 1), present };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null)
    .sort((a, b) => a.from - b.from || a.to - b.to);

  const stays: Stay[] = [];
  for (const r of roles) {
    const last = stays[stays.length - 1];
    const key = companyKey(r.company);
    // Only the stay straight before this one can absorb it: a different company in between makes this a return, so a new stay.
    if (last && key && key === companyKey(last.company) && r.from <= last.to + SAME_COMPANY_GAP) {
      last.to = Math.max(last.to, r.to);
      last.present = last.present || r.present;
      last.roles += 1;
      if (r.title && !last.titles.includes(r.title)) last.titles.push(r.title);
    } else {
      stays.push({ company: r.company, titles: r.title ? [r.title] : [], from: r.from, to: r.to, present: r.present, roles: 1 });
    }
  }
  return stays;
}

/** Shorter than a year and already over. A job they are still in is not counted: it has not had the time yet. */
export const isShortStay = (s: Stay) => !s.present && s.to - s.from < SHORT_STAY_MONTHS;
