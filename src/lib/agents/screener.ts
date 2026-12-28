import type { SupabaseClient } from "@supabase/supabase-js";
import { generateTextWithFallback } from "@/lib/ai-providers";
import type { ScreenAction } from "./labels";

// The Screener reads each new applicant against the role and writes a short brief for the recruiter: the verdict the CRM
// already holds, what is good, what is missing, and three things to ask on the call. It never contacts anyone and never
// rejects anyone: "Suggest pass" is only a suggestion the recruiter confirms. The AI writes the questions only; if it is
// paused, out of free quota, or fails, the questions are built from the gaps, so every applicant still gets a brief.

type Assessment = { missing?: string[]; positives?: string[]; red_flags?: string[]; recommendation?: string };
type LinkRow = {
  id: string;
  candidate_id: string;
  mandate_id: string;
  stage: string;
  created_at: string;
  match_assessment: Assessment | null;
  candidates: Record<string, unknown> | null;
  mandates: { role_title: string | null; must_haves: unknown; jd_candidate_profile: string | null; experience_min: number | null; experience_max: number | null; budget_min: number | null; budget_max: number | null } | null;
};

const strs = (v: unknown, n: number): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((x) => x.trim().slice(0, 160)).slice(0, n) : []);

export function actionFor(recommendation: string | undefined, redFlags: number): ScreenAction {
  if (recommendation === "Not a Fit") return "suggest_pass";
  if (recommendation === "Needs a call") return "call_unknown";
  if (recommendation === "Strong Fit" && redFlags === 0) return "call_now";
  return "call_probe";
}

// Questions built from the gaps alone, used when the AI is unavailable.
function plainQuestions(a: Assessment): string[] {
  const out: string[] = [];
  for (const m of strs(a.missing, 3)) out.push(`${m.replace(/\s*\(.*\)\s*$/, "")}: can you tell me about this?`);
  for (const r of strs(a.red_flags, 2)) out.push(`We noticed: ${r.toLowerCase()}. How do you see it?`);
  if (out.length < 3) out.push("What made you apply for this role, and what would you want from the next job?");
  if (out.length < 3) out.push("What is your notice period, and could it be shorter?");
  return out.slice(0, 3);
}

async function aiQuestions(row: LinkRow, a: Assessment): Promise<{ headline: string; questions: string[] } | null> {
  const c = row.candidates ?? {};
  const m = row.mandates;
  const facts = [
    c.current_job_title && `Job now: ${c.current_job_title}`,
    c.current_employer && `Employer: ${c.current_employer}`,
    c.total_experience_years != null && `Experience: ${c.total_experience_years} years`,
    c.current_fixed_ctc != null && `Current fixed pay: ${c.current_fixed_ctc}`,
    c.expected_fixed_ctc != null && `Expected fixed pay: ${c.expected_fixed_ctc}`,
    c.notice_period && `Notice: ${c.notice_period}`,
    c.current_location && `Location: ${c.current_location}`,
    typeof c.ai_summary === "string" && c.ai_summary && `Summary: ${(c.ai_summary as string).slice(0, 500)}`,
  ].filter(Boolean).join("\n");
  const prompt = `You help a recruiter prepare a first screening call. Never mention any client or company name for the role.
Role: ${m?.role_title ?? "Role"}
Experience asked: ${m?.experience_min ?? "?"} to ${m?.experience_max ?? "?"} years
Must-haves: ${JSON.stringify(m?.must_haves ?? []).slice(0, 600)}
What the role needs from a person: ${(m?.jd_candidate_profile ?? "").slice(0, 600)}

Candidate:
${facts}
Good signs: ${strs(a.positives, 5).join("; ") || "none noted"}
Missing or unknown: ${strs(a.missing, 5).join("; ") || "none"}
Concerns: ${strs(a.red_flags, 5).join("; ") || "none"}

Reply with JSON only: {"headline": "one plain sentence, under 25 words, on how well this person fits and why", "questions": ["three short, specific questions to ask on the call that settle the missing or concerning points; plain words, no jargon"]}`;
  try {
    const r = await generateTextWithFallback(prompt, { json: true, thinkingBudget: 0 });
    const j = JSON.parse(r.text.replace(/^```(?:json)?|```$/g, "").trim()) as { headline?: unknown; questions?: unknown };
    const questions = strs(j.questions, 3);
    const headline = typeof j.headline === "string" ? j.headline.trim().slice(0, 220) : "";
    if (!headline || questions.length < 2) return null;
    return { headline, questions };
  } catch {
    return null;
  }
}

export type ScreenerResult = { considered: number; written: number; byAi: number; skipped: string };

// Who gets screened: applicants (came through the job link or answered this role's questions) on open roles, still at the
// first stages, not yet spoken to, not yet screened. Newest first, capped per run so free AI quotas last.
export async function runScreener(admin: SupabaseClient, opts: { limit?: number; aiLimit?: number } = {}): Promise<ScreenerResult> {
  const limit = opts.limit ?? 30;
  let aiLeft = opts.aiLimit ?? 12;
  const since = new Date(Date.now() - 14 * 86_400_000).toISOString();

  const { data: links, error } = await admin
    .from("candidate_mandate_links")
    .select(
      "id, candidate_id, mandate_id, stage, created_at, match_assessment, candidates(full_name, current_job_title, current_employer, total_experience_years, current_fixed_ctc, expected_fixed_ctc, notice_period, current_location, ai_summary), mandates!inner(role_title, must_haves, jd_candidate_profile, experience_min, experience_max, budget_min, budget_max, status)"
    )
    .in("stage", ["sourced", "screened"])
    .eq("mandates.status", "open")
    .not("match_assessment", "is", null)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(300);
  if (error) return { considered: 0, written: 0, byAi: 0, skipped: error.message };
  const rows = (links ?? []) as unknown as LinkRow[];
  if (!rows.length) return { considered: 0, written: 0, byAi: 0, skipped: "" };

  const ids = rows.map((r) => r.id);
  const candIds = Array.from(new Set(rows.map((r) => r.candidate_id)));
  const [{ data: done }, { data: calls }, { data: applies }, { data: answers }] = await Promise.all([
    admin.from("agent_screenings").select("link_id").in("link_id", ids),
    admin.from("call_logs").select("candidate_id, mandate_id").in("candidate_id", candIds),
    admin.from("audit_log").select("entity_id, detail").eq("action", "quick_apply_submitted").in("entity_id", candIds),
    admin.from("mandate_application_answers").select("candidate_id, mandate_id").in("candidate_id", candIds),
  ]);
  const screened = new Set(((done ?? []) as { link_id: string }[]).map((d) => d.link_id));
  const spoken = new Set(((calls ?? []) as { candidate_id: string }[]).map((c) => c.candidate_id));
  const applied = new Set<string>();
  for (const a of (applies ?? []) as { entity_id: string; detail: { mandate_id?: string } | null }[]) if (a.detail?.mandate_id) applied.add(`${a.entity_id}:${a.detail.mandate_id}`);
  for (const a of (answers ?? []) as { candidate_id: string; mandate_id: string }[]) applied.add(`${a.candidate_id}:${a.mandate_id}`);

  const todo = rows.filter((r) => !screened.has(r.id) && !spoken.has(r.candidate_id) && applied.has(`${r.candidate_id}:${r.mandate_id}`)).slice(0, limit);
  let written = 0;
  let byAi = 0;
  for (const row of todo) {
    const a = row.match_assessment ?? {};
    const action = actionFor(a.recommendation, strs(a.red_flags, 9).length);
    let headline = "";
    let questions: string[] = [];
    let usedAi = false;
    if (aiLeft > 0) {
      const ai = await aiQuestions(row, a);
      if (ai) {
        headline = ai.headline;
        questions = ai.questions;
        usedAi = true;
        byAi++;
      } else {
        aiLeft = 0; // out of quota or paused: stop asking for the rest of this run
      }
      if (aiLeft > 0) aiLeft--;
    }
    if (!usedAi) {
      questions = plainQuestions(a);
      const first = strs(a.positives, 1)[0];
      headline = `${a.recommendation ?? "Needs a call"}${first ? `: ${first.charAt(0).toLowerCase()}${first.slice(1)}` : ""}.`.slice(0, 220);
    }
    const { error: insErr } = await admin.from("agent_screenings").insert({
      link_id: row.id,
      candidate_id: row.candidate_id,
      mandate_id: row.mandate_id,
      verdict: a.recommendation ?? null,
      action,
      headline,
      strengths: strs(a.positives, 4),
      gaps: [...strs(a.red_flags, 3), ...strs(a.missing, 3)].slice(0, 5),
      questions,
      by_ai: usedAi,
    });
    if (!insErr) {
      written++;
      await admin.from("candidate_mandate_links").update({ agent_screened_at: new Date().toISOString() }).eq("id", row.id);
    }
  }
  return { considered: todo.length, written, byAi, skipped: "" };
}
