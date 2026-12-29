import { BarChart3 } from "lucide-react";

export type NudgeResults = {
  stages: { stage: number; sent: number; done_3d: number; done_7d: number; first_at: string | null; last_at: string | null }[];
  baseline: { people: number; done_7d: number };
  totals: { emails: number; people: number; finished_after: number };
};

const STAGE_LABEL: Record<number, string> = { 1: "First reminder", 2: "Second reminder", 3: "Third reminder" };
const WHEN: Record<number, string> = { 1: "day 3", 2: "day 7", 3: "day 14" };
const pct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : "–");
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" }) : "");

// Does a reminder beat doing nothing? A stage "helps" when its 7-day finish rate is at least 1.5 times the
// baseline and at least half a point higher; otherwise it shows "No clear effect" instead of claiming a win.
function verdict(rate: number, base: number) {
  if (rate >= base * 1.5 && rate - base >= 0.005) return { text: "Helps", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" };
  return { text: "No clear effect", cls: "bg-slate-100 text-slate-600 ring-slate-200" };
}

export default function NudgeResultsPanel({ data }: { data: NudgeResults | null }) {
  if (!data || data.stages.length === 0) return null;
  const base = data.baseline.people > 0 ? data.baseline.done_7d / data.baseline.people : 0;
  const finishedShare = data.totals.people > 0 ? data.totals.finished_after / data.totals.people : 0;
  return (
    <section className="mb-5 rounded-lg border border-slate-100 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold text-slate-900 dark:text-slate-100">
        <BarChart3 className="h-4 w-4 text-slate-400" /> Do the profile reminders work?
      </h2>
      <p className="mb-3 text-[13px] text-slate-500 dark:text-slate-400">
        Of the people we emailed, how many finished their profile within 7 days, compared with people nobody emailed.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-[14px]">
          <thead>
            <tr className="border-b border-slate-100 text-xs font-medium uppercase tracking-wide text-slate-400 dark:border-slate-800">
              <th className="py-2 pr-3 font-medium">Reminder</th>
              <th className="py-2 pr-3 text-right font-medium">Emails sent</th>
              <th className="py-2 pr-3 text-right font-medium">Finished in 3 days</th>
              <th className="py-2 pr-3 text-right font-medium">Finished in 7 days</th>
              <th className="py-2 text-right font-medium">Compared with no email</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {data.stages.map((s) => {
              const rate = s.sent > 0 ? s.done_7d / s.sent : 0;
              const v = verdict(rate, base);
              return (
                <tr key={s.stage} className="border-b border-slate-50 dark:border-slate-800/60">
                  <td className="py-2.5 pr-3">
                    <span className="font-medium text-slate-900 dark:text-slate-100">{STAGE_LABEL[s.stage] ?? `Reminder ${s.stage}`}</span>
                    <span className="ml-1.5 text-[13px] text-slate-400">{WHEN[s.stage] ?? ""}</span>
                  </td>
                  <td className="py-2.5 pr-3 text-right">{s.sent.toLocaleString("en-IN")}</td>
                  <td className="py-2.5 pr-3 text-right">{s.done_3d} <span className="text-slate-400">({pct(s.done_3d, s.sent)})</span></td>
                  <td className="py-2.5 pr-3 text-right">{s.done_7d} <span className="text-slate-400">({pct(s.done_7d, s.sent)})</span></td>
                  <td className="py-2.5 text-right"><span className={`rounded-full px-2.5 py-1 text-[13px] font-medium ring-1 ${v.cls}`}>{v.text}</span></td>
                </tr>
              );
            })}
            <tr>
              <td className="py-2.5 pr-3 text-slate-500">Nobody emailed</td>
              <td className="py-2.5 pr-3 text-right text-slate-500">{data.baseline.people.toLocaleString("en-IN")}</td>
              <td className="py-2.5 pr-3 text-right text-slate-400">–</td>
              <td className="py-2.5 pr-3 text-right text-slate-500">{data.baseline.done_7d} <span className="text-slate-400">({pct(data.baseline.done_7d, data.baseline.people)})</span></td>
              <td className="py-2.5 text-right text-[13px] text-slate-400">the baseline</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[13px] text-slate-500 dark:text-slate-400">
        {data.totals.emails.toLocaleString("en-IN")} reminders went to {data.totals.people.toLocaleString("en-IN")} people ({day(data.stages[0].first_at)} to {day(data.stages.reduce((a, s) => (s.last_at && (!a || s.last_at > a) ? s.last_at : a), null as string | null))}); {data.totals.finished_after} of them ({(finishedShare * 100).toFixed(1)}%) have finished their profile since.
      </p>
      <p className="mt-1 text-[13px] text-slate-400">
        Read it as a guide, not proof: the numbers are small, the two groups joined at different times, and welcome emails, calls and outreach also prompt people. &ldquo;Nobody emailed&rdquo; means people who joined in the last 6 months and were still unfinished at day 3.
      </p>
    </section>
  );
}
