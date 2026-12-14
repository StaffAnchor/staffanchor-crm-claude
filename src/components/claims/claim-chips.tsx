import { lapsesSoon } from "@/lib/claim-rules";
import type { Claim, ClaimInfo } from "@/lib/claims";

export type RowClaims = { claims: Claim[]; unreachable: ClaimInfo["unreachable"] };

const base = "max-w-full truncate rounded-full px-2.5 py-0.5 text-[13px] font-semibold";

// A whole row is coloured when a recruiter has taken the person: amber for a teammate, teal for you. A teammate's claim
// wins, as it is the one to stay clear of. Returns null when nobody has them, so the list keeps its usual row colours.
export function claimRowTint(claims: Claim[] | undefined, active: boolean): string | null {
  if (!claims?.length) return null;
  if (claims.some((c) => !c.mine)) return `shadow-[inset_4px_0_0_var(--color-amber-500)] ${active ? "bg-amber-100 dark:bg-amber-900/50" : "bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/40"}`;
  return `shadow-[inset_4px_0_0_var(--color-teal-600)] ${active ? "bg-teal-100 dark:bg-teal-900/50" : "bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/40 dark:hover:bg-teal-900/40"}`;
}

// One chip per claim, naming the role and the recruiter. The same wording and colours on every list.
export default function ClaimChips({ row, className = "mt-1" }: { row?: RowClaims; className?: string }) {
  if (!row || (!row.claims.length && !row.unreachable)) return null;
  // Only rendered for data already loaded, so "today" is read once per render.
  const now = new Date().getTime();
  return (
    <div className={`flex min-w-0 flex-col items-start gap-1 ${className}`}>
      {row.claims.map((c) => {
        const soon = lapsesSoon(c.expiresAt, now);
        const label = `Claimed for ${c.role} by ${c.byName}${soon ? " · lapses within a day" : ""}`;
        return (
          <span key={`${c.mandateId}-${c.byId}`} title={label} className={`${base} ${c.mine ? "bg-teal-50 text-teal-800 dark:bg-teal-950/40 dark:text-teal-200" : "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"}`}>
            {label}
          </span>
        );
      })}
      {row.unreachable && (
        <span className={`${base} bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-200`}>
          {row.unreachable.wrongNumber ? "Wrong number" : `No answer after ${row.unreachable.tries} tries`}
        </span>
      )}
    </div>
  );
}
