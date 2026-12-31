import type { VoiceOutcome } from "@/lib/voice/read";

/** What a recruiter needs to know about the latest AI call to one person on one role: whether it is waiting, live, done or missed, and what it found. */
export type AiCallInfo = {
  state: "waiting" | "calling" | "reading" | "summary" | "no_answer" | "failed";
  /** When the call started (or, if never connected, was last tried). */
  at: string | null;
  durationS: number | null;
  tries: number;
  headline: string | null;
  decision: string | null;
  why: string[];
  summary: string;
};

type CallRow = { candidate_id: string; status: string; created_at: string; started_at: string | null; last_attempt_at: string | null; duration_s: number | null; attempts: number | null; outcome: VoiceOutcome | null };

/** One entry per person: their newest real call (test calls and skipped rows are not calls). Rows must come newest first. */
export function aiCallsByCandidate(rows: CallRow[]): Record<string, AiCallInfo> {
  const out: Record<string, AiCallInfo> = {};
  for (const r of rows) {
    if (out[r.candidate_id] || r.status === "test" || r.status === "skipped" || r.status === "opted_out") continue;
    const o = r.outcome;
    const state: AiCallInfo["state"] | null =
      r.status === "queued" ? "waiting"
      : r.status === "dialing" || r.status === "in_progress" ? "calling"
      : r.status === "completed" ? (o?.proposal?.summary || o?.verdict ? "summary" : "reading")
      : r.status === "no_answer" ? "no_answer"
      : r.status === "failed" ? "failed"
      : null;
    if (!state) continue;
    out[r.candidate_id] = {
      state,
      at: r.started_at ?? r.last_attempt_at ?? r.created_at,
      durationS: r.duration_s ?? null,
      tries: r.attempts ?? 0,
      headline: o?.verdict?.headline ?? null,
      decision: o?.verdict?.decision ?? null,
      why: (o?.verdict?.why ?? []).slice(0, 3),
      summary: o?.proposal?.summary ?? "",
    };
  }
  return out;
}

export const AI_CALL_CHIP: Record<AiCallInfo["state"], { text: string; cls: string }> = {
  waiting: { text: "AI call · waiting", cls: "border border-slate-300 bg-white text-slate-600 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-300" },
  calling: { text: "AI call · live", cls: "border border-teal-600 bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-200" },
  reading: { text: "AI call · reading", cls: "border border-teal-600 bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-200" },
  summary: { text: "AI call · summary", cls: "bg-teal-600 text-white" },
  no_answer: { text: "AI call · no answer", cls: "border border-amber-500 bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200" },
  failed: { text: "AI call · failed", cls: "border border-amber-500 bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200" },
};
