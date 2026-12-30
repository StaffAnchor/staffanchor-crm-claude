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
  overdueText: string | null;
  chips: Chip[];
}) {
  const openish = status === "open" || status === "draft";
  const stale = status === "open" && daysOpen >= 45;
  // One quiet line instead of five big tiles. Zero reads grey, a role open too long reads amber, and the one thing that moves
  // (new applicants) is the only coloured piece.
  const facts: { n: string; label: string; muted: boolean; warn?: boolean }[] = [
    { n: String(pipeline), label: "in pipeline", muted: pipeline === 0 },
    { n: String(sent), label: "with the client", muted: sent === 0 },
    { n: `${placed} of ${headcount}`, label: "filled", muted: placed === 0 },
    ...(openish ? [{ n: `${daysOpen}d`, label: status === "draft" ? "old" : "open", muted: false, warn: stale }] : []),
  ];
  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[14px] tabular-nums">
        {facts.map((f) => (
          <span key={f.label} className="inline-flex items-baseline gap-1.5">
            <b className={`text-[17px] font-semibold ${f.warn ? "text-amber-700 dark:text-amber-300" : f.muted ? "text-slate-400 dark:text-slate-500" : "text-slate-900 dark:text-slate-100"}`}>{f.n}</b>
            <span className="text-slate-500">{f.label}</span>
          </span>
        ))}
        <AppliedRecentButton count={applied48} variant="soft" />
      </div>
      {(overdueText || chips.length > 0) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[14px] text-slate-600 dark:text-slate-300">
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
