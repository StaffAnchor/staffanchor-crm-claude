// Review before sharing. Every person not yet shared can be with a reviewer or with a recruiter; the database
// enforces the lock (trigger fn_needs_ok, rpc link_ok). This is the screens' side of it.

export type OkStatus = "waiting" | "check" | "ok" | "no";
export type OkEntry = { by: string; name: string | null; at: string; action: "ask" | "ok" | "check" | "answer" | "no"; note: string | null };

export const OK_SAYS: Record<OkEntry["action"], string> = { ask: "sent it for review", ok: "said go ahead", check: "asked to check", answer: "answered", no: "said no" };

export const okCls: Record<OkStatus, string> = {
  waiting: "bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200",
  check: "bg-violet-100 text-violet-900 dark:bg-violet-950/50 dark:text-violet-200",
  ok: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200",
  no: "bg-rose-100 text-rose-900 dark:bg-rose-950/50 dark:text-rose-200",
};

export const firstName = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || null;

export type Person = { id: string; full_name: string | null; email: string; role: string; can_review?: boolean | null };
export type Reviewer = { id: string; name: string };

const named = (p: Person): Reviewer => ({ id: p.id, name: firstName(p.full_name) ?? p.email.split("@")[0] });
const reviews = (p: Person) => p.role === "admin" || (!!p.can_review && (p.role === "recruiter" || p.role === "partner"));

// Admins always review; recruiters and partners only when given the right on the Team page.
export const reviewersFrom = (people: Person[]): Reviewer[] => people.filter(reviews).sort((a, b) => Number(b.role === "admin") - Number(a.role === "admin")).map(named);

// Who a reviewer can send a profile to: recruiters and partners, those without review rights first.
export const recruitersFrom = (people: Person[]): Reviewer[] =>
  people.filter((p) => p.role === "recruiter" || p.role === "partner").sort((a, b) => Number(reviews(a)) - Number(reviews(b))).map(named);

export const staffNames = (people: Person[]): Record<string, string> => Object.fromEntries(people.filter((p) => ["admin", "recruiter", "partner"].includes(p.role)).map((p) => [p.id, named(p).name]));

// The short tag that says whose turn it is.
export function turnText(l: { ok_status: OkStatus | null; ok_reviewer: string | null; ok_asked_by: string | null; ok_thread?: OkEntry[] | null }, names: Record<string, string>, meId?: string) {
  if (meId && l.ok_status === "waiting" && l.ok_reviewer === meId) return "Needs your review";
  if (meId && l.ok_status === "check" && l.ok_asked_by === meId) return "You to check";
  if (meId && l.ok_status === "ok" && l.ok_asked_by === meId) return l.ok_thread?.length && !l.ok_thread.some((e) => e.action === "ask") ? "Assigned to you" : `${names[l.ok_reviewer ?? ""] ?? "Reviewer"} said go ahead`;
  if (l.ok_status === "waiting") return `With ${names[l.ok_reviewer ?? ""] ?? "reviewer"}: review`;
  if (l.ok_status === "check") return `With ${names[l.ok_asked_by ?? ""] ?? "recruiter"}: check`;
  // Nobody asked: a reviewer picked this person and handed them over.
  if (l.ok_status === "ok" && l.ok_thread?.length && !l.ok_thread.some((e) => e.action === "ask")) return `Assigned to ${names[l.ok_asked_by ?? ""] ?? "recruiter"}`;
  if (l.ok_status === "ok") return `With ${names[l.ok_asked_by ?? ""] ?? "recruiter"}: go ahead`;
  return l.ok_status === "no" ? "Not this one" : null;
}

export type TurnRow = { ok_status: OkStatus; ok_reviewer: string | null; ok_asked_by: string | null };

// The To do list, from one person's point of view. An admin sees every review, a reviewer the ones sent to them.
export function splitTurns<T extends TurnRow>(rows: T[], me: { id: string; isAdmin: boolean; isReviewer: boolean }) {
  const sentToMe = rows.filter((r) => r.ok_asked_by === me.id && (r.ok_status === "ok" || r.ok_status === "check"));
  const mine = me.isReviewer ? rows.filter((r) => me.isAdmin || r.ok_reviewer === me.id) : [];
  const toReview = mine.filter((r) => r.ok_status === "waiting");
  const yours = [
    { title: "To review", rows: toReview },
    { title: "Call and share", rows: sentToMe.filter((r) => r.ok_status === "ok") },
    { title: "Check and come back", rows: sentToMe.filter((r) => r.ok_status === "check") },
  ].filter((g) => g.rows.length > 0);
  const others = me.isReviewer
    ? mine.filter((r) => r.ok_status !== "waiting" && r.ok_asked_by !== me.id)
    : rows.filter((r) => r.ok_status === "waiting" && r.ok_asked_by === me.id);
  return { yours, others, count: yours.reduce((n, g) => n + g.rows.length, 0) };
}

export const TURN_STAGES_DONE = "(rejected,pulled_back,submitted,client_interview,client_shortlisted,offer,placed)";

// Is this person on a role waiting for something from me?
export function isYourTurn(l: { ok_status?: OkStatus | null; ok_reviewer?: string | null; ok_asked_by?: string | null; in_shortlist?: boolean | null; stage: string }, me: { id: string | null; isAdmin: boolean; isReviewer: boolean }) {
  if (!me.id || l.in_shortlist || TURN_STAGES_DONE.slice(1, -1).split(",").includes(l.stage)) return false;
  if (l.ok_status === "waiting") return me.isAdmin || (me.isReviewer && l.ok_reviewer === me.id);
  return (l.ok_status === "ok" || l.ok_status === "check") && l.ok_asked_by === me.id;
}

// Two directions: the recruiter asked for a view, or a reviewer picked someone and handed them over.
export const wasAsked = (l: { ok_thread?: OkEntry[] | null }) => !!l.ok_thread?.some((e) => e.action === "ask");
export const wasAssigned = (l: { ok_thread?: OkEntry[] | null }) => !!l.ok_thread?.length && !wasAsked(l);
