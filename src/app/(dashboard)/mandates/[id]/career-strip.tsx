// A person's whole career on one line: each job is a block as long as the time they stayed, so job-hopping and long stays
// are visible before reading anything. It uses the jobs already on the profile (their own entries if they made any,
// otherwise the ones read from the CV); nothing new is fetched.
type Entry = { title?: string | null; company?: string | null; start_month?: string | null; end_month?: string | null };
type Job = { title: string; company: string; from: number; to: number; present: boolean };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const idx = (m: string | null | undefined): number | null => {
  const hit = /^(\d{4})-(\d{1,2})/.exec(String(m ?? ""));
  if (!hit) return null;
  const mo = Number(hit[2]);
  return mo >= 1 && mo <= 12 ? Number(hit[1]) * 12 + (mo - 1) : null;
};
const label = (i: number) => `${MONTHS[i % 12]} ${Math.floor(i / 12)}`;
const span = (months: number) => {
  const y = Math.floor(months / 12);
  const m = months % 12;
  return y && m ? `${y}y ${m}m` : y ? `${y}y` : `${Math.max(m, 1)}m`;
};

function jobsOf(profile: unknown, resume: unknown, now: number): Job[] {
  const pick = (v: unknown) => (Array.isArray(v) ? (v as Entry[]) : []);
  const own = pick(profile).filter((e) => idx(e.start_month) !== null);
  const list = own.length ? own : pick(resume);
  const out: Job[] = [];
  for (const e of list) {
    const from = idx(e.start_month);
    if (from === null || from > now) continue;
    const ended = idx(e.end_month);
    const present = ended === null;
    const to = Math.min(Math.max(ended ?? now, from + 1), now + 1);
    out.push({ title: (e.title ?? "").trim(), company: (e.company ?? "").trim(), from, to, present });
  }
  return out.sort((a, b) => a.from - b.from);
}

export default function CareerStrip({ profile, resume }: { profile: unknown; resume: unknown }) {
  const d = new Date();
  const now = d.getFullYear() * 12 + d.getMonth();
  const jobs = jobsOf(profile, resume, now);
  if (jobs.length < 2) return null;

  const start = jobs[0].from;
  const end = Math.max(now + 1, ...jobs.map((j) => j.to));
  const total = Math.max(end - start, 1);
  const longest = jobs.reduce((a, b) => (b.to - b.from > a.to - a.from ? b : a));
  const gapOf = (i: number) => (i === 0 ? 0 : Math.max(jobs[i].from - jobs[i - 1].to, 0));
  const summary = `${jobs.length} jobs since ${Math.floor(start / 12)}. Longest: ${span(longest.to - longest.from)}${longest.company ? ` at ${longest.company}` : ""}.`;

  return (
    <div className="mt-3 max-w-xl" role="img" aria-label={`Career timeline. ${summary}`}>
      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        {jobs.map((j, i) => {
          const gap = gapOf(i);
          const tip = `${j.title || "Role"}${j.company ? ` at ${j.company}` : ""} · ${label(j.from)} to ${j.present ? "now" : label(j.to - 1)} · ${span(j.to - j.from)}`;
          return (
            <span key={`${j.from}-${i}`} className="flex" style={{ width: `${((j.to - j.from + gap) / total) * 100}%` }}>
              {gap > 0 && <span style={{ width: `${(gap / (j.to - j.from + gap)) * 100}%` }} />}
              <span
                title={tip}
                className={`h-full flex-1 border-r border-white dark:border-slate-900 ${j.present ? "bg-teal-600" : i % 2 ? "bg-teal-300 dark:bg-teal-700" : "bg-teal-400/80 dark:bg-teal-600/60"}`}
              />
            </span>
          );
        })}
      </div>
      <p className="mt-1 flex justify-between text-[12px] text-slate-400">
        <span>{Math.floor(start / 12)}</span>
        <span className="truncate px-2 text-center">{summary}</span>
        <span>Now</span>
      </p>
    </div>
  );
}
