// Where a person stands with the client. Every screen that counts "sent to the client", "waiting for the client" or
// "overdue" reads it from here, so the same words always mean the same number.
export type ClientLink = {
  stage: string | null;
  in_shortlist?: boolean | null;
  client_feedback?: string | null;
  client_decision_at?: string | null;
  shortlisted_at?: string | null;
  stage_updated_at?: string | null;
};

export type ClientPile = "waiting" | "shortlisted" | "interview" | "offer" | "placed" | "passed" | "pulled";

// The columns a query needs for the functions below.
export const CLIENT_LINK_COLUMNS = "stage, in_shortlist, client_feedback, client_decision_at, shortlisted_at, stage_updated_at";
export const CLIENT_WAIT_DAYS = 4;

const SENT_STAGES = new Set(["submitted", "client_interview", "client_shortlisted", "offer", "placed"]);

// null means the client has never seen this person.
export function clientPile(l: ClientLink): ClientPile | null {
  const seen = !!l.in_shortlist || SENT_STAGES.has(l.stage ?? "") || (l.client_feedback === "not_interested" && !!l.client_decision_at);
  if (!seen) return null;
  if (l.stage === "pulled_back") return "pulled";
  if (l.stage === "placed") return "placed";
  if (l.stage === "offer") return "offer";
  if (l.stage === "client_interview" || l.stage === "client_shortlisted") return "interview";
  if (l.stage === "rejected" || l.client_feedback === "not_interested") return "passed";
  if (l.client_feedback === "interested") return "shortlisted";
  return "waiting";
}

export const sharedAt = (l: ClientLink): string | null => l.shortlisted_at ?? l.stage_updated_at ?? null;

// Sent, no answer yet, and past the point where it is worth chasing.
export function isOverdue(l: ClientLink, now: number, days = CLIENT_WAIT_DAYS): boolean {
  const at = sharedAt(l);
  return clientPile(l) === "waiting" && !!at && now - new Date(at).getTime() > days * 86_400_000;
}
