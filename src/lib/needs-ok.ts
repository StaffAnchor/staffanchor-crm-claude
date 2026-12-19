// "Needs my OK": some people, or everyone on a role being learnt, wait for an admin's go-ahead before they are
// shared with the client. The database enforces the lock (trigger fn_needs_ok); this is the screens' side of it.

export type OkStatus = "waiting" | "check" | "ok" | "no";
export type OkEntry = { by: string; name: string | null; at: string; action: "ask" | "ok" | "check" | "answer" | "no"; note: string | null };

export const OK_SAYS: Record<OkEntry["action"], string> = { ask: "asked for an OK", ok: "gave the OK", check: "asked to check", answer: "answered", no: "said no" };

export const okChip: Record<OkStatus, { text: string; cls: string }> = {
  waiting: { text: "Waiting for OK", cls: "bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200" },
  check: { text: "Check first", cls: "bg-violet-100 text-violet-900 dark:bg-violet-950/50 dark:text-violet-200" },
  ok: { text: "OK to proceed", cls: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200" },
  no: { text: "Not this one", cls: "bg-rose-100 text-rose-900 dark:bg-rose-950/50 dark:text-rose-200" },
};

export const firstName = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || null;

export type Reviewer = { id: string; name: string };
// Admins always review; recruiters and partners only when given the right on the Team page.
export const reviewersFrom = (people: { id: string; full_name: string | null; email: string; role: string; can_review?: boolean | null }[]): Reviewer[] =>
  people
    .filter((p) => p.role === "admin" || (!!p.can_review && (p.role === "recruiter" || p.role === "partner")))
    .sort((a, b) => Number(b.role === "admin") - Number(a.role === "admin"))
    .map((p) => ({ id: p.id, name: firstName(p.full_name) ?? p.email.split("@")[0] }));
