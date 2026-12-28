import type { SupabaseClient } from "@supabase/supabase-js";
import { generateTextWithFallback } from "@/lib/ai-providers";

// What a senior recruiter who knows this kind of selling would ask on the phone for THIS role. It is written once when a
// campaign is made, shown to the recruiter before anything is approved, and handed to the voice agent as one block of text.
// The AI writes the questions from the role's own description plus the field playbooks below; if it is paused or fails, the
// role's existing screening questions are used instead, so a campaign never goes out without role-specific questions.

export type BriefQuestion = { ask: string; probe: string; strong: string };

const PLAYBOOKS = `Field playbooks (use the one that fits the role; combine them if the role spans fields):
- Government, PSU and public-sector sales: which buyers (central ministries, state departments, named PSUs, defence, smart-city bodies); how deals were won (open tender or L1, GeM, nomination, through a system integrator or OEM partner); empanelments held; typical deal size; length of the sales cycle and the budget cycle; repeat orders; how they handle payment delays.
- Channel and partner sales: what channel they built (from scratch or inherited); how many partners were active (not just signed); the types (distributors, resellers, MSSPs, system integrators, training partners); share of revenue that came through channel; partner programme, incentives and enablement; how they handled channel conflict with direct sales; their own quota through channel.
- Enterprise and SaaS account executive: customer segment and geography; average deal size and cycle; quota and last year's attainment; how much pipeline they sourced themselves; who they sold to (titles) and how many stakeholders; competitors met.
- Sales team lead or manager: team size and structure; target and attainment; hiring and attrition; how they coach; tools and process they ran; the number they are most proud of.
- Technology and cybersecurity sales: what they sold and to whom; technical depth (do they run demos and proofs of concept themselves); compliance or certification angle; partner or reseller involvement.
Ask for names and numbers, not adjectives.`;

type Mandate = {
  role_title: string;
  jd_overview: string | null;
  jd_responsibilities: string | null;
  jd_candidate_profile: string | null;
  must_haves: string[] | null;
  selling_style: string | null;
  deal_size_band: string | null;
  sub_domains: string[] | null;
  screening_questions: unknown;
};

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");

function fallbackFromScreening(sq: unknown): BriefQuestion[] {
  if (!Array.isArray(sq)) return [];
  return (sq as { text?: unknown; answer_type?: unknown; source?: unknown }[])
    .filter((q) => typeof q.text === "string" && q.source !== "system" && !/laptop|home workspace|shift timing|hybrid/i.test(q.text as string))
    .slice(0, 4)
    .map((q) => ({ ask: clip(q.text, 220), probe: "Ask for a specific example with names and numbers.", strong: "A concrete example with figures." }));
}

/** Up to four expert questions for the role, or the role's own screening questions if the AI is unavailable. */
export async function buildRoleBrief(admin: SupabaseClient, mandateId: string): Promise<{ questions: BriefQuestion[]; byAi: boolean }> {
  const { data } = await admin
    .from("mandates")
    .select("role_title, jd_overview, jd_responsibilities, jd_candidate_profile, must_haves, selling_style, deal_size_band, sub_domains, screening_questions")
    .eq("id", mandateId)
    .maybeSingle();
  const m = data as Mandate | null;
  if (!m) return { questions: [], byAi: false };

  const prompt = `You are a senior recruiter who has placed sales leaders in exactly this field for years. A phone assistant will call candidates for the role below and must sound like you: specific, curious, never generic. Write the role-specific questions it should ask AFTER it has covered the basics (experience, notice period, pay, location, shifts, reason for change), so do not repeat those.

ROLE: ${clip(m.role_title, 120)}
ABOUT THE ROLE: ${clip(m.jd_overview, 700)}
RESPONSIBILITIES: ${clip(m.jd_responsibilities, 700)}
WHO WE WANT: ${clip(m.jd_candidate_profile, 600)}
MUST-HAVES: ${(m.must_haves ?? []).map((x) => clip(x, 100)).join("; ")}
SELLING STYLE: ${clip(m.selling_style, 80)}  DEAL SIZE BAND: ${clip(m.deal_size_band, 60)}  AREAS: ${(m.sub_domains ?? []).join(", ")}

${PLAYBOOKS}

Rules:
- Return 3 or 4 questions, in the order a good conversation would flow, easiest first.
- Each question is one thing only, in plain spoken English a candidate in India would find natural, under 30 words.
- "probe" is the single follow-up to use when the answer is vague (ask for names, numbers or a real example).
- "strong" is what a strong answer sounds like, in under 20 words, so the recruiter can judge later.
- Never name the hiring company. Never mention pay or budget. Never invent facts about the role.

Return ONLY JSON: {"questions":[{"ask":"","probe":"","strong":""}]}`;

  try {
    const r = await generateTextWithFallback(prompt, { json: true, thinkingBudget: 0 });
    const j = JSON.parse(r.text.replace(/^```(?:json)?|```$/g, "").trim()) as { questions?: unknown };
    const qs = (Array.isArray(j.questions) ? j.questions : [])
      .map((q) => q as Record<string, unknown>)
      .map((q) => ({ ask: clip(q.ask, 220), probe: clip(q.probe, 200), strong: clip(q.strong, 160) }))
      .filter((q) => q.ask.length > 10)
      .slice(0, 4);
    if (qs.length >= 2) return { questions: qs, byAi: true };
  } catch {
    // fall through
  }
  return { questions: fallbackFromScreening(m.screening_questions), byAi: false };
}

/** The one block of text the voice agent receives. */
export function renderBrief(qs: BriefQuestion[]): string {
  return qs.map((q, i) => `${i + 1}. Ask: ${q.ask} If vague: ${q.probe} A strong answer: ${q.strong}`).join(" | ");
}
