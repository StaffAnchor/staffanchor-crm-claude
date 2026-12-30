import { isShortStay, staysOf, type Stay } from "@/lib/career-jobs";

// A person's whole career on one line: each stay is a block as long as the time they stayed, so job-hopping and long stays
// are visible before reading anything. Back-to-back roles at one company are one stay (a promotion is not a new job), coming
// back to an earlier company is a new stay, and a stay that ended in under a year is red. It uses the jobs already on the
// profile (their own entries if they made any, otherwise the ones read from the CV); nothing new is fetched.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const label = (i: number) => `${MONTHS[i % 12]} ${Math.floor(i / 12)}`;
const span = (months: number) => {
  const y = Math.floor(months / 12);
  const m = months % 12;
  return y && m ? `${y}y ${m}m` : y ? `${y}y` : `${Math.max(m, 1)}m`;
};

export default function CareerStrip({ profile, resume }: { profile: unknown; resume: unknown }) {
  const d = new Date();
  const now = d.getFullYear() * 12 + d.getMonth();
  const stays = staysOf(profile, resume, now);
  if (stays.length < 2) return null;

  const start = stays[0].from;
  const end = Math.max(now + 1, ...stays.map((s) => s.to));
  const total = Math.max(end - start, 1);
  const longest = stays.reduce((a, b) => (b.to - b.from > a.to - a.from ? b : a));
  const short = stays.filter(isShortStay).length;
  // Roles that overlap (two jobs at once) are drawn one after the other so the line never runs past its end.
  const drawn = stays.reduce<{ s: Stay; gap: number; len: number; end: number }[]>((acc, s) => {
    const cursor = acc.length ? acc[acc.length - 1].end : start;
    const from = Math.max(s.from, cursor);
    const to = Math.max(s.to, from + 1);
    return [...acc, { s, gap: from - cursor, len: to - from, end: to }];
  }, []);
  const drawnTotal = Math.max((drawn[drawn.length - 1]?.end ?? start) - start, total);
  const summary = `${stays.length} ${stays.length === 1 ? "job" : "jobs"} since ${Math.floor(start / 12)}. Longest: ${span(longest.to - longest.from)}${longest.company ? ` at ${longest.company}` : ""}.`;
  const tip = (s: Stay) =>
    `${s.company || "Company not listed"} · ${s.titles.join(" → ") || "Role not listed"} · ${label(s.from)} to ${s.present ? "now" : label(s.to - 1)} · ${span(s.to - s.from)}${isShortStay(s) ? " · under a year" : ""}`;

  return (
    <div className="mt-3 max-w-xl" role="img" aria-label={`Career timeline. ${summary}${short ? ` ${short} under a year.` : ""}`}>
      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        {drawn.map(({ s, gap, len }, i) => (
          <span key={`${s.from}-${i}`} className="flex" style={{ width: `${((len + gap) / drawnTotal) * 100}%` }}>
            {gap > 0 && <span style={{ width: `${(gap / (len + gap)) * 100}%` }} />}
            <span
              title={tip(s)}
              className={`h-full flex-1 border-r border-white dark:border-slate-900 ${
                s.present ? "bg-teal-600" : isShortStay(s) ? "bg-rose-400 dark:bg-rose-500" : i % 2 ? "bg-teal-300 dark:bg-teal-700" : "bg-teal-400/80 dark:bg-teal-600/60"
              }`}
            />
          </span>
        ))}
      </div>
      <p className="mt-1 flex justify-between text-[12px] text-slate-400">
        <span>{Math.floor(start / 12)}</span>
        <span className="truncate px-2 text-center">
          {summary}
          {short > 0 && <span className="ml-1 font-medium text-rose-500">{short} under a year.</span>}
        </span>
        <span>Now</span>
      </p>
    </div>
  );
}
