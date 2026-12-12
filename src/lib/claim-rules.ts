// The rules for "I'll reach out" claims, with no database in them so they can be checked on their own.
// Used by every screen and by the server, so a claim means the same thing everywhere.
export const CLAIM_DAYS = 3;
export const MAX_FAILED_TRIES = 3;
const DAY = 86_400_000;

export type RuleTouch = { sent_by: string; at: string; channel: string; kind: string };

// A claim stands until: the claimer does nothing for 3 days (every contact of theirs restarts the clock), or they call 3
// times with no answer since last getting through, or they log a wrong number or "not interested".
export function claimState(claim: { claimed_by: string; claimed_at: string }, touches: RuleTouch[], now: number): { stands: boolean; expiresAt: string } {
  const start = Date.parse(claim.claimed_at);
  const mine = touches.filter((t) => t.sent_by === claim.claimed_by && Date.parse(t.at) >= start).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  let lastActive = start;
  let misses = 0;
  let ended = false;
  for (const t of mine) {
    lastActive = Math.max(lastActive, Date.parse(t.at));
    if (t.channel !== "call") continue;
    if (t.kind === "reached" || t.kind === "call_later") {
      misses = 0;
      ended = false;
    } else if (t.kind === "no_answer") misses += 1;
    else if (t.kind === "wrong_number" || t.kind === "not_interested") ended = true;
  }
  const expires = lastActive + CLAIM_DAYS * DAY;
  return { stands: !ended && misses < MAX_FAILED_TRIES && expires > now, expiresAt: new Date(expires).toISOString() };
}

// A claim only matters while the person is still in play on that role.
const OVER = new Set(["rejected", "pulled_back", "placed"]);
export function roleIsLive(mandateStatus: string | null | undefined, linkStage: string | null | undefined): boolean {
  return mandateStatus === "open" && !!linkStage && !OVER.has(linkStage);
}

export const lapsesSoon = (expiresAt: string, now: number) => Date.parse(expiresAt) - now <= DAY;
