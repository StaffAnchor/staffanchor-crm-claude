import AppliedRecentButton from "./applied-recent-button";

type Chip = { label: string; danger: boolean };

// The five numbers that say where a role stands, in the same order and words as the Roles list, then one plain sentence
// and any flags. Server component: the only client piece is the 48-hour button.
export default function RoleKeyNumbers({
  pipeline,
  sent,
  placed,
  headcount,
  daysOpen,
  status,
  applied48,
  stand,
  overdueText,
  chips,
}: {
  pipeline: number;
  sent: number;
  placed: number;
  headcount: number;
  daysOpen: number;
  status: string;
  applied48: number;
  stand: string | null;
  overdueText: string | null;
  chips: Chip[];
}) {
  const openish = status === "open" || status === "draft";
  const stale = status === "open" && daysOpen >= 45;
  const cells: { label: string; value: string; muted: boolean; warn?: boolean }[] = [
    { label: "Pipeline", value: String(pipeline), muted: pipeline === 0 },
    { label: "Sent to client", value: String(sent), muted: sent === 0 },
    { label: "Filled", value: `${placed}/${headcount}`, muted: placed === 0 },
    { label: status === "draft" ? "Age" : "Open", value: openish ? `${daysOpen}d` : "\u2013", muted: !openish, warn: stale },
  ];
  return (
    <div className="mt-3 border-y border-slate-200/80 py-3 dark:border-slate-800">
      <dl className="flex flex-wrap items-end gap-x-9 gap-y-3 tabular-nums">
        {cells.map((c) => (
          <div key={c.label}>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">{c.label}</dt>
            <dd className={`mt-1 text-[24px] font-semibold leading-none ${c.warn ? "text-amber-700 dark:text-amber-300" : c.muted ? "text-slate-300 dark:text-slate-600" : "text-slate-900 dark:text-slate-100"}`}>{c.value}</dd>
          </div>
        ))}
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Applied 48h</dt>
          <dd className="mt-1 flex h-6 items-center"><AppliedRecentButton count={applied48} variant="stat" /></dd>
        </div>
      </dl>
      {(stand || overdueText || chips.length > 0) && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[14px] text-slate-600 dark:text-slate-300">
          {stand && <span>{stand}</span>}
          {overdueText && <span className="font-medium text-amber-700 dark:text-amber-400">{overdueText}</span>}
          {chips.map((f) => (
            <span key={f.label} className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[13px] font-medium ${f.danger ? "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300" : "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${f.danger ? "bg-rose-500" : "bg-amber-500"}`} aria-hidden />
              {f.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
