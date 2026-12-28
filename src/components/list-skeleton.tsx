// Shown at once while a list page loads, so a click responds immediately instead of freezing the old page.
export default function ListSkeleton({ label, rows = 8, wide = false }: { label: string; rows?: number; wide?: boolean }) {
  const bar = "animate-pulse rounded-md bg-slate-200/70 dark:bg-slate-800";
  return (
    <div className={`mx-auto px-3 py-6 md:px-5 ${wide ? "max-w-[1500px]" : "max-w-[1100px]"}`} aria-busy="true" aria-label={`Loading ${label}`}>
      <div className={`${bar} mb-4 h-7 w-48`} />
      <div className="mb-4 flex flex-wrap gap-2">
        {Array.from({ length: 5 }).map((_, i) => <div key={i} className={`${bar} h-7 w-24 rounded-full`} />)}
      </div>
      <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center gap-4 border-b border-slate-100 px-4 py-3 last:border-b-0 dark:border-slate-800">
            <div className={`${bar} h-4 w-56`} />
            <div className={`${bar} h-4 w-24`} />
            <div className={`${bar} ml-auto h-4 w-32`} />
          </div>
        ))}
      </div>
    </div>
  );
}
