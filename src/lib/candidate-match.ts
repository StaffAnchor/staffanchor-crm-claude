import type { SupabaseClient } from "@supabase/supabase-js";
import { generateTextWithFallback } from "@/lib/ai-providers";
import { ensureMandateEmbedding } from "@/lib/embeddings";
import { anyOfItems, conceptGroups, termGroups, termsFor, textHasAny } from "@/lib/must-terms";
import { clientNameKeys, implausiblePay, worksAtClient } from "@/lib/match-guards";
import { getLatestOutcomeWeights, outcomeAdjustedScore } from "@/lib/outcome-weights";
import { STRONG_BOOST_SAME_AREA, WEAK_PENALTY, reasonLabel, type ProfileRating, type ProfileRatingRow } from "@/lib/profile-rating";
import {
  confirmationKey,
  confirmationMap,
  matchTier,
  parseBasis,
  summarizeMustHaves,
  type Confirmation,
  type EvidenceBasis,
} from "@/lib/requirement-confirmations";

// Three-way per-requirement verdict -- this is the crux of the accuracy
// upgrade. "not_met" means the data actively contradicts/fails the
// requirement (e.g. stated experience is outside the mandated range, or a
// language list is given and the required language isn't in it) -- a real
// gap. "unclear" means the requirement is simply never addressed anywhere
// in the candidate's data (profile fields, self-assessment, resume text) --
// this is NOT the same as failing it, it just means nobody has asked yet,
// so the recruiter should confirm on a call rather than reject outright.
// Conflating these two (as the old must_haves_missing array did) is exactly
// the kind of false-negative that makes AI matching feel untrustworthy.
export type RequirementStatus = "met" | "not_met" | "unclear";

export type RequirementCheck = {
  requirement: string;
  status: RequirementStatus;
  // Short grounding note: the specific fact that justified the verdict, or
  // for "unclear", a plain confirmation this simply wasn't mentioned.
  evidence: string;
  // Where the verdict came from: read straight from the CV ("stated"), worked
  // out by the AI from employer/title/profile shape ("inferred"), or answered
  // by a recruiter on a call ("confirmed"). null = not labelled.
  basis?: EvidenceBasis | null;
};

// Named, weighted components behind the overall score -- computed by the
// same Gemini call using an explicit formula (see prompt below), not a
// black box. Surfaced so a recruiter can click the score and see exactly
// why a candidate landed at, say, 62 instead of just trusting a number.
export type ScoreBreakdown = {
  must_haves_fit: number; // 0-100, weighted ~50% of score
  good_to_haves_fit: number; // 0-100, weighted ~10%
  experience_fit: number; // 0-100, weighted ~20%
  domain_relevance: number; // 0-100, weighted ~20%
  notes: string; // one or two sentences on what pulled the score up/down
};

export type CandidateMatch = {
  candidate_id: string;
  full_name: string;
  score: number;
  score_breakdown: ScoreBreakdown | null;
  // Score re-weighted using outcome-derived component weights instead of the
  // fixed 50/10/20/20 the prompt targets -- null until enough resolved
  // pipeline outcomes exist (see lib/outcome-weights.ts). Never shown as a
  // replacement for "score"; used only as a secondary sort signal so the
  // ranking itself gets sharper as real placement/rejection data accrues.
  outcome_adjusted_score: number | null;
  // 0-1 pgvector cosine similarity between this candidate and the mandate,
  // when this candidate came through the semantic recall path (null for
  // SQL-prefilter-only or override-path candidates). Snapshotted into
  // candidate_mandate_links.match_embedding_similarity on add-to-pipeline so
  // it becomes training signal for the outcome re-ranker.
  embedding_similarity: number | null;
  reason: string;
  must_haves: RequirementCheck[];
  good_to_haves: RequirementCheck[];
  // Hard-filter flag: true iff every must-have clause is "met" (or there
  // are no must-haves at all). A missing/unclear must-have means this
  // candidate does NOT qualify as a match, full stop -- good-to-haves never
  // affect this, they're bonus-only. Downstream UI uses this to split
  // "matched" vs "not matched" rather than relying on the numeric score
  // alone, which can look deceptively close even when a hard requirement
  // failed.
  meets_all_must_haves: boolean;
  // True when no must-have is contradicted (some may still be "to confirm").
  // These candidates are worth a call; only a contradicted must-have rules
  // someone out.
  qualifies?: boolean;
  to_confirm?: number;
  // The recruiter's overall verdict on this candidate's CV (internal only).
  // Weak candidates are marked down on every role; strong ones are lifted on
  // roles in their own area.
  profile_rating?: ProfileRating | null;
  // Attached directly from the candidate's own row data (never from the
  // LLM) so it's exact, not a paraphrase -- lets the match list itself flag
  // "no AI summary yet" and stability score without a second round trip to
  // the candidate's profile.
  stability_score: number | null;
  has_ai_summary: boolean;
  current_job_title: string | null;
  current_employer: string | null;
  current_location: string | null;
  total_experience_years: number | null;
  expected_fixed_ctc: number | null;
  notice_period: string | null;
  // Set when the pay on file cannot be right for the person's experience (see match-guards.ts): confirm it on a call.
  pay_check?: string | null;
};

// Mandate-specific decision-support read -- distinct from
// candidates.ai_decision_flags (a generic, once-per-candidate assessment
// that never changes across mandates and was confusing recruiters exactly
// for that reason: the same "red flags" showed up no matter which mandate
// they were looking at, and a simply-unstated field like CTC got lumped in
// with genuine red flags). This is derived deterministically from the
// per-requirement met/not_met/unclear verdicts this module already
// computes for THIS mandate -- met -> positive, not_met -> red flag
// (evidence actively contradicts the requirement), unclear -> missing
// (simply never addressed, not a strike against the candidate). No extra
// AI call: same Gemini response, just recategorized.
export type MandateAssessment = {
  recommendation: "Strong Fit" | "Fit with Reservations" | "Not a Fit";
  positives: string[];
  red_flags: string[];
  missing: string[];
};

function recommendationForScore(score: number, mustHaves: RequirementCheck[]): MandateAssessment["recommendation"] {
  // Same 75/50 thresholds as matchScoreTone() in mandate-candidates-table.tsx
  // -- keeps the AI Read badge and the Match-score badge color-coded
  // consistently instead of two competing scales. Must-haves are a hard
  // filter now (see CandidateMatch.meets_all_must_haves): missing even one
  // caps the recommendation at "Not a Fit" regardless of how strong the
  // rest of the profile is -- a high score from good-to-haves/experience/
  // domain alone should never read as "Strong Fit" when a hard requirement
  // failed.
  // Contradicted must-have = not a fit. A must-have that is merely unconfirmed
  // is a reason to call, not a reason to skip: it can't read "Strong Fit"
  // until confirmed, but it is never written off for being unmentioned.
  const s = summarizeMustHaves(mustHaves);
  if (!s.qualifies) return "Not a Fit";
  if (s.toConfirm > 0) return score >= 50 ? "Fit with Reservations" : "Not a Fit";
  if (score >= 75) return "Strong Fit";
  if (score >= 50) return "Fit with Reservations";
  return "Not a Fit";
}

export function buildMatchAssessment(
  m: Pick<CandidateMatch, "score" | "must_haves" | "good_to_haves" | "meets_all_must_haves">
): MandateAssessment {
  const all = [...(m.must_haves ?? []), ...(m.good_to_haves ?? [])];
  return {
    recommendation: recommendationForScore(m.score, m.must_haves ?? []),
    positives: all.filter((r) => r.status === "met").map((r) => `${r.requirement}: ${r.evidence}`),
    red_flags: all.filter((r) => r.status === "not_met").map((r) => `${r.requirement}: ${r.evidence}`),
    missing: all.filter((r) => r.status === "unclear").map((r) => `${r.requirement} (confirm on call)`),
  };
}

// Fully confirmed first, then "nothing contradicted but some to confirm",
// then contradicted; within a tier, more confirmed must-haves, then score.
function byTierThenScore(a: CandidateMatch, b: CandidateMatch): number {
  const ta = matchTier(a.must_haves);
  const tb = matchTier(b.must_haves);
  if (ta !== tb) return ta - tb;
  const metA = a.must_haves.filter((c) => c.status === "met").length;
  const metB = b.must_haves.filter((c) => c.status === "met").length;
  if (metB !== metA) return metB - metA;
  return (b.outcome_adjusted_score ?? b.score) - (a.outcome_adjusted_score ?? a.score);
}

/**
 * A recruiter's call-confirmed answer beats the AI's read, for that candidate
 * and that mandate. Replaces the matching checks, marks them "confirmed", and
 * re-scores the must-have component so ranking reflects it.
 */
export function applyConfirmations<T extends CandidateMatch>(matches: T[], confirmations: Confirmation[]): T[] {
  if (confirmations.length === 0) return matches;
  const byKey = confirmationMap(confirmations);
  return matches.map((m) => {
    let changed = false;
    const apply = (checks: RequirementCheck[]) =>
      checks.map((c) => {
        const conf = byKey.get(confirmationKey(m.candidate_id, c.requirement));
        if (!conf) return c;
        changed = true;
        return {
          requirement: c.requirement,
          status: conf.status,
          basis: "confirmed" as const,
          evidence: `Confirmed by ${conf.confirmed_by_name ?? "a recruiter"}${conf.note ? `: ${conf.note}` : ""}`,
        };
      });
    const must = apply(m.must_haves);
    const good = apply(m.good_to_haves);
    if (!changed) return m;
    const sum = summarizeMustHaves(must);
    let score = m.score;
    let breakdown = m.score_breakdown;
    if (breakdown) {
      const mustFit = mustHaveFitScore(must);
      const goodFit = goodToHaveFitScore(good);
      breakdown = { ...breakdown, must_haves_fit: mustFit, good_to_haves_fit: goodFit };
      score = Math.round(mustFit * 0.5 + goodFit * 0.1 + breakdown.experience_fit * 0.2 + breakdown.domain_relevance * 0.2);
    }
    return { ...m, must_haves: must, good_to_haves: good, meets_all_must_haves: sum.meetsAll, qualifies: sum.qualifies, to_confirm: sum.toConfirm, score, score_breakdown: breakdown };
  });
}

async function loadProfileRatings(supabase: SupabaseClient, ids: string[]): Promise<Map<string, ProfileRatingRow>> {
  if (ids.length === 0) return new Map();
  const { data } = await supabase
    .from("candidate_profile_ratings")
    .select("candidate_id, rating, reasons, note, rated_by_name")
    .in("candidate_id", ids);
  return new Map(((data ?? []) as ProfileRatingRow[]).map((r) => [r.candidate_id, r]));
}

// A strong profile only lifts a role in the same area as the candidate's own
// work (same sub-domain, or same category when the role names no sub-domain).
function sameArea(c: { category?: string | null; sub_domain?: string | null; secondary_sub_domains?: string[] | null }, m: { category?: string | null; sub_domain?: string | null }): boolean {
  if (m.sub_domain) return c.sub_domain === m.sub_domain || !!c.secondary_sub_domains?.includes(m.sub_domain);
  return !!m.category && c.category === m.category;
}

/** Weak profile: -15 on every role. Strong profile: +6 on roles in the same area. Explained in the reason line. */
export function applyProfileRatings<T extends CandidateMatch>(matches: T[], ratings: Map<string, ProfileRatingRow>, isSameArea: (candidateId: string) => boolean): T[] {
  if (ratings.size === 0) return matches;
  return matches.map((m) => {
    const r = ratings.get(m.candidate_id);
    if (!r) return m;
    const delta = r.rating === "weak" ? -WEAK_PENALTY : isSameArea(m.candidate_id) ? STRONG_BOOST_SAME_AREA : 0;
    const why = r.reasons.map(reasonLabel).join(", ");
    const tag = r.rating === "weak" ? `Marked weak profile${why ? ` (${why})` : ""}` : `Marked strong profile${why ? ` (${why})` : ""}`;
    return {
      ...m,
      profile_rating: r.rating,
      score: Math.max(0, Math.min(100, m.score + delta)),
      outcome_adjusted_score: m.outcome_adjusted_score == null ? null : Math.max(0, Math.min(100, m.outcome_adjusted_score + delta)),
      reason: `${m.reason}${m.reason ? " · " : ""}${tag}${delta ? ` (${delta > 0 ? "+" : ""}${delta})` : ""}`,
    };
  });
}

async function loadConfirmations(supabase: SupabaseClient, mandateId: string): Promise<Confirmation[]> {
  const { data } = await supabase
    .from("requirement_confirmations")
    .select("candidate_id, requirement, status, note, confirmed_by_name")
    .eq("mandate_id", mandateId);
  return (data ?? []) as Confirmation[];
}

export type MatchMandateResult =
  | { ok: true; matches: CandidateMatch[]; scanned: number; calibration: { positive: number; negative: number }; requirementsChecked: string[]; leftOut?: { overBudget: number; atClient: number } }
  | { ok: false; status: number; error: string };

// Stages that represent the recruiter having actively said "yes" to a
// candidate for this specific mandate -- used as positive calibration
// signal (below), not just "in the pipeline".
const POSITIVE_STAGES = new Set(["shortlisted", "submitted", "client_interview", "offer", "placed"]);

// Hoisted to module scope so both the AI-scored matcher and the
// zero-AI deterministic matcher (below) select an identical candidate
// shape from the same shortlist-building logic -- one column list, two
// scoring strategies.
const SELECT_COLUMNS =
  "id, full_name, current_job_title, current_employer, category, sub_domain, secondary_sub_domains, total_experience_years, current_location, open_to_relocation, notice_period, expected_fixed_ctc, current_fixed_ctc, skills, skill_inventory, current_industry, industries, segment_data, self_assessment, recruiter_assessment, resume_text, ai_summary, stability_score, talent_micro_index";

type CandidateRow = {
  id: string;
  full_name: string;
  current_job_title: string | null;
  current_employer: string | null;
  category: string | null;
  sub_domain: string | null;
  secondary_sub_domains: string[] | null;
  total_experience_years: number | null;
  current_location: string | null;
  open_to_relocation: string | null;
  notice_period: string | null;
  expected_fixed_ctc: number | null;
  current_fixed_ctc: number | null;
  skills: string | null;
  skill_inventory: Record<string, unknown> | null;
  current_industry: string | null;
  industries: string[] | null;
  segment_data: Record<string, unknown> | null;
  self_assessment: Record<string, unknown> | null;
  recruiter_assessment: Record<string, unknown> | null;
  resume_text: string | null;
  ai_summary: string | null;
  stability_score: number | null;
  talent_micro_index: Record<string, unknown> | null;
};

function parseJsonArray(raw: string): CandidateMatch[] | null {
  const cleaned = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  // The fence-strip above only helps when the WHOLE response is the fenced
  // block with nothing else. Models (Groq/Mistral especially, but Gemini
  // too under some prompts) sometimes wrap the JSON in a sentence or two
  // ("Here are the matching candidates:\n```json\n[...]\n```\nLet me know if...")
  // which left the leading/trailing prose in `cleaned` and broke JSON.parse
  // outright -- observed in production as "Could not parse AI response as
  // JSON" on prompt search even though a provider had responded fine.
  // Fallback: if a direct parse fails, extract the substring between the
  // first '[' or '{' and its matching last ']' or '}' and retry once.
  try {
    const parsed = JSON.parse(cleaned);
    if (Array.isArray(parsed)) return parsed as CandidateMatch[];
    if (parsed && Array.isArray((parsed as { matches?: unknown }).matches)) {
      return (parsed as { matches: CandidateMatch[] }).matches;
    }
  } catch {
    // fall through to the extraction retry below
  }

  const firstBracket = cleaned.search(/[[{]/);
  const lastArrayClose = cleaned.lastIndexOf("]");
  const lastObjectClose = cleaned.lastIndexOf("}");
  const lastBracket = Math.max(lastArrayClose, lastObjectClose);
  if (firstBracket === -1 || lastBracket === -1 || lastBracket <= firstBracket) return null;
  const extracted = cleaned.slice(firstBracket, lastBracket + 1);
  try {
    const parsed = JSON.parse(extracted);
    if (Array.isArray(parsed)) return parsed as CandidateMatch[];
    if (parsed && Array.isArray((parsed as { matches?: unknown }).matches)) {
      return (parsed as { matches: CandidateMatch[] }).matches;
    }
  } catch {
    // genuinely malformed (e.g. truncated mid-array) -- give up.
  }
  return null;
}

/**
 * Finds and AI-ranks candidates from the existing pool against a mandate's
 * JD + must-haves/good-to-haves. Two stage pipeline to keep this bounded and
 * cheap as the candidate pool grows:
 *   1. Cheap SQL pre-filter on category/sub-domain/experience/CTC/location
 *      overlap -- narrows thousands of candidates down to a shortlist.
 *   2. That shortlist's profiles (+ cached resume text) are sent to Gemini
 *      in one call to score, rank, and explain fit against the JD and
 *      must-have/good-to-have checklist.
 */
export async function matchCandidatesForMandate(
  mandateId: string,
  supabase: SupabaseClient,
  options?: {
    // Free-text, ad hoc extra requirements typed by a recruiter for one
    // specific search -- e.g. "Punjabi language is must, 5-9 years
    // experience mandatory, B2C Sales mandatory". These are treated as
    // ADDITIONAL hard must-haves layered on top of the mandate's own
    // must_haves for this run only; they are never written back to the
    // mandate record, so the standard cached match (and every other
    // recruiter's view of this mandate) is unaffected. Lets a recruiter
    // probe "what if I also required X" without editing the JD.
    extraCriteria?: string;
    // Gated proactive matcher (api/cron/proactive-match-sweep): when set,
    // skip the SQL pre-filter and embedding recall entirely and evaluate
    // ONLY these specific candidate ids against the mandate -- these are
    // candidates a cheap pgvector similarity check already flagged as
    // strong prospects for this mandate, so there's no need to re-derive
    // a pool; just run the same clause-level Gemini evaluation on them.
    candidateIdsOverride?: string[];
    // "Score pipeline" flow (mandate-candidates-view.tsx "Score pipeline"
    // button): scoring already-linked candidates is the whole point there,
    // so the normal "don't re-suggest candidates already on this mandate"
    // exclusion below must NOT apply when this is set. Only meaningful
    // together with candidateIdsOverride.
    includeAlreadyLinked?: boolean;
    // "Score pipeline" wants a score for as many of the (already bounded,
    // pre-qualified) linked candidates as reasonably possible, not just the
    // usual top-20-worth-surfacing-as-new-suggestions cap.
    maxResults?: number;
    // The default prompt tells the model to omit weak/irrelevant
    // candidates rather than pad the list -- exactly right when
    // suggesting NEW candidates from the wide pool, but wrong for "Score
    // pipeline": every candidate here is already on the mandate, so the
    // recruiter wants a score for literally all of them (including low
    // ones), not a filtered subset of "worth suggesting" ones.
    scoreAllProvided?: boolean;
  }
): Promise<MatchMandateResult> {
  const { data: mandate, error: mandateError } = await supabase
    .from("mandates")
    .select(
      "id, role_title, client_id, client_name, category, sub_domain, sub_domains, city, budget_min, budget_max, experience_min, experience_max, job_description, jd_overview, jd_responsibilities, jd_candidate_profile, must_haves, good_to_haves, embedding, embedding_source_hash, practice_id, seniority_band"
    )
    .eq("id", mandateId)
    .single();

  if (mandateError || !mandate) {
    return { ok: false, status: 404, error: "Mandate not found" };
  }
  const m = mandate;

  if (!process.env.GEMINI_API_KEY && !process.env.GROQ_API_KEY && !process.env.MISTRAL_API_KEY) {
    return {
      ok: false,
      status: 503,
      error: "AI matching is not configured yet (set GEMINI_API_KEY, GROQ_API_KEY, or MISTRAL_API_KEY on the server).",
    };
  }

  // Already-linked candidates don't need to be suggested again. This same
  // query also doubles as the recruiter-feedback signal for this mandate --
  // stage tells us who they've actively said yes to (shortlisted onward)
  // vs explicitly rejected, which feeds the calibration block below.
  const { data: existingLinks } = await supabase
    .from("candidate_mandate_links")
    .select(
      "candidate_id, stage, rejection_reason, candidates(current_job_title, current_employer, category, sub_domain, total_experience_years, current_location, skills, current_industry)"
    )
    .eq("mandate_id", mandateId);
  const linkedIds = new Set((existingLinks ?? []).map((l) => l.candidate_id as string));

  type LinkedCandidateProfile = {
    current_job_title: string | null;
    current_employer: string | null;
    category: string | null;
    sub_domain: string | null;
    total_experience_years: number | null;
    current_location: string | null;
    skills: string | null;
    current_industry: string | null;
  };

  const positiveExamples: (LinkedCandidateProfile & { stage: string })[] = [];
  const negativeExamples: (LinkedCandidateProfile & { rejection_reason: string | null })[] = [];
  for (const link of existingLinks ?? []) {
    const profile = link.candidates as unknown as LinkedCandidateProfile | null;
    if (!profile) continue;
    if (link.stage === "rejected") {
      negativeExamples.push({ ...profile, rejection_reason: (link.rejection_reason as string | null) ?? null });
    } else if (POSITIVE_STAGES.has(link.stage as string)) {
      positiveExamples.push({ ...profile, stage: link.stage as string });
    }
  }
  // Bounded so this stays a light calibration nudge, not a second full
  // dataset dump into the prompt -- most recent 12 of each is plenty of
  // signal for "what does a good/bad fit look like on this mandate".
  const calibrationPositive = positiveExamples.slice(-12);
  const calibrationNegative = negativeExamples.slice(-12);

  // Stage 1: cheap SQL pre-filter. Same category is required (a B2C hunter
  // profile isn't useful for a B2B enterprise mandate); sub-domain, location,
  // and experience/CTC are soft signals folded into scoring below rather than
  // hard filters, since a strong adjacent-domain candidate is still worth
  // surfacing to the recruiter with a lower score.
  const override = options?.candidateIdsOverride;
  let candidates: CandidateRow[];
  const similarityById = new Map<string, number>();
  // Populated only on the normal (non-override) path below -- see the
  // practice-pool recall comment there for why.
  const practiceSeniorityByCandidate = new Map<string, string>();

  if (override && override.length > 0) {
    // Proactive-matcher path: the pool is already known (a pgvector
    // similarity check upstream already decided these are worth a real
    // look), so skip the SQL pre-filter and semantic recall entirely.
    const { data: overridePool, error: overrideError } = await supabase
      .from("candidates")
      .select(SELECT_COLUMNS)
      .in("id", override);
    if (overrideError) {
      return { ok: false, status: 500, error: overrideError.message };
    }
    candidates = options?.includeAlreadyLinked
      ? ((overridePool ?? []) as CandidateRow[])
      : ((overridePool ?? []) as CandidateRow[]).filter((c) => !linkedIds.has(c.id));
  } else {
    // Stage 1: cheap SQL pre-filter. Same category is required (a B2C hunter
    // profile isn't useful for a B2B enterprise mandate); sub-domain, location,
    // and experience/CTC are soft signals folded into scoring below rather than
    // hard filters, since a strong adjacent-domain candidate is still worth
    // surfacing to the recruiter with a lower score.
    let query = supabase.from("candidates").select(SELECT_COLUMNS).neq("status", "awaiting_input").limit(400);
    if (mandate.category) query = query.eq("category", mandate.category);

    const { data: pool, error: poolError } = await query;
    if (poolError) {
      return { ok: false, status: 500, error: poolError.message };
    }

    candidates = ((pool ?? []) as CandidateRow[]).filter((c) => !linkedIds.has(c.id));

    // Practice-pool recall: when this mandate is tagged to a practice (see
    // mandates.practice_id / recruiter_practices / candidate_practices),
    // make sure every candidate in that practice's pool is actually
    // evaluated -- not just whichever ones happened to land in the
    // category-filtered top-400 above. This is what makes the mandate's
    // practice tag actually affect who gets suggested, rather than being
    // purely cosmetic metadata. Kept as a pool-inclusion + scoring boost
    // (not a hard filter) since practice tagging is still sparse across
    // the historical candidate base -- a hard filter would return nothing
    // for most mandates today.
    if (mandate.practice_id) {
      const { data: practiceLinks } = await supabase
        .from("candidate_practices")
        .select("candidate_id, seniority_band")
        .eq("practice_id", mandate.practice_id);
      const existingIds = new Set(candidates.map((c) => c.id));
      const missingIds: string[] = [];
      for (const link of practiceLinks ?? []) {
        practiceSeniorityByCandidate.set(link.candidate_id as string, link.seniority_band as string);
        if (!linkedIds.has(link.candidate_id as string) && !existingIds.has(link.candidate_id as string)) {
          missingIds.push(link.candidate_id as string);
        }
      }
      if (missingIds.length > 0) {
        const { data: extraPracticeCandidates } = await supabase
          .from("candidates")
          .select(SELECT_COLUMNS)
          .in("id", missingIds)
          .neq("status", "awaiting_input");
        for (const c of (extraPracticeCandidates ?? []) as CandidateRow[]) candidates.push(c);
      }
    }

    // Semantic recall: a fast, "does the system already remember someone
    // like this" pass over every candidate's stored embedding (computed by
    // the embed-candidates cron), independent of the SQL prefilter above.
    // Catches strong adjacent-domain or oddly-categorized candidates the
    // rigid category/sub_domain/experience/CTC filter would otherwise never
    // surface, without spending an extra Gemini call -- everything still
    // funnels into the single scoring call below. mandate.embedding is
    // computed lazily here (cheap -- one embedding call, not a full Gemini
    // generation) rather than via its own cron, since mandates change far
    // less often than candidates are created.
    try {
      const mandateEmbedding = await ensureMandateEmbedding(
        {
          id: mandate.id,
          role_title: mandate.role_title,
          category: mandate.category,
          sub_domain: mandate.sub_domain,
          sub_domains: (mandate as { sub_domains?: string[] | null }).sub_domains ?? null,
          job_description: mandate.job_description,
          jd_overview: (mandate as { jd_overview?: string | null }).jd_overview ?? null,
          jd_responsibilities: (mandate as { jd_responsibilities?: string | null }).jd_responsibilities ?? null,
          jd_candidate_profile: (mandate as { jd_candidate_profile?: string | null }).jd_candidate_profile ?? null,
          must_haves: mandate.must_haves as string[] | null,
          good_to_haves: mandate.good_to_haves as string[] | null,
          embedding_source_hash: (mandate as { embedding_source_hash?: string | null }).embedding_source_hash ?? null,
        },
        supabase
      );

      if (mandateEmbedding) {
        const { data: semanticMatches } = await supabase.rpc("match_candidates", {
          query_embedding: mandateEmbedding,
          match_count: 100,
        });
        const existingIds = new Set(candidates.map((c) => c.id));
        const newIds: string[] = [];
        for (const sm of (semanticMatches ?? []) as { id: string; status: string; similarity: number }[]) {
          if (linkedIds.has(sm.id) || sm.status === "awaiting_input") continue;
          similarityById.set(sm.id, sm.similarity);
          if (!existingIds.has(sm.id)) newIds.push(sm.id);
        }
        if (newIds.length > 0) {
          const { data: extra } = await supabase.from("candidates").select(SELECT_COLUMNS).in("id", newIds);
          for (const c of (extra ?? []) as CandidateRow[]) candidates.push(c);
        }
      }
    } catch (err) {
      // Best-effort recall path -- a failure here should never block matching,
      // just fall back to the SQL-prefilter-only pool.
      console.error("Embedding-based recall failed for mandate match", mandateId, err);
    }
  }

  const calibration = { positive: calibrationPositive.length, negative: calibrationNegative.length };

  if (candidates.length === 0) {
    return { ok: true, matches: [], scanned: 0, calibration, requirementsChecked: (m.must_haves as string[] | null) ?? [] };
  }

  // Score a cheap heuristic to rank/trim the pool before spending AI tokens
  // on it -- keeps the Gemini call bounded to a sane shortlist size. Blends
  // in the embedding similarity (0-1, scaled to 0-3) so a semantically
  // strong match that the rigid filters above would score zero on still
  // has a real shot at making the shortlist.
  function heuristicScore(c: CandidateRow): number {
    let s = (similarityById.get(c.id) ?? 0) * 3;
    if (practiceSeniorityByCandidate.has(c.id)) {
      s += 3;
      if ((m as { seniority_band?: string | null }).seniority_band && practiceSeniorityByCandidate.get(c.id) === (m as { seniority_band?: string | null }).seniority_band) {
        s += 1.5;
      }
    }
    if (m.sub_domain && c.sub_domain === m.sub_domain) s += 3;
    if (m.sub_domain && c.secondary_sub_domains?.includes(m.sub_domain)) s += 1.5;
    if (m.city && c.current_location?.toLowerCase().includes(String(m.city).toLowerCase())) s += 1.5;
    if (m.city && c.open_to_relocation && /yes|open/i.test(c.open_to_relocation)) s += 0.5;
    if (
      m.experience_min != null &&
      m.experience_max != null &&
      c.total_experience_years != null &&
      c.total_experience_years >= m.experience_min &&
      c.total_experience_years <= m.experience_max
    ) {
      s += 2;
    }
    if (
      m.budget_max != null &&
      c.expected_fixed_ctc != null &&
      c.expected_fixed_ctc <= Number(m.budget_max) * 1.15
    ) {
      s += 1;
    }
    return s;
  }

  // Expanded 60 -> 150: made affordable by sending the compact
  // talent_micro_index (~120 words) per candidate below instead of full
  // resume text/self-assessment/recruiter-scorecard blobs, so 150 fits in
  // roughly the token budget 60 used to need. Override path (proactive
  // matcher) already hands us a small, pre-qualified set, so the cap here
  // is a no-op for it.
  const shortlist = candidates
    .map((c) => ({ c, s: heuristicScore(c) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, 150)
    .map(({ c }) => c);

  // Durable, recruiter-confirmed facts (candidate_verified_facts) -- these
  // are candidate-intrinsic signals a recruiter has explicitly verified
  // (e.g. "resume claims don't hold up on a call", "job-hops without good
  // reason"), NOT raw rejection reasons from some other mandate. Fetched
  // for just this shortlist and folded into each factSheet below so the
  // scoring/reasoning can weigh them without ever silently penalizing a
  // candidate for something mandate-specific and irrelevant here.
  const verifiedFactsByCandidate = new Map<string, { fact_type: string; note: string | null }[]>();
  try {
    const { data: verifiedFacts } = await supabase
      .from("candidate_verified_facts")
      .select("candidate_id, fact_type, note")
      .in(
        "candidate_id",
        shortlist.map((c) => c.id)
      );
    for (const f of verifiedFacts ?? []) {
      const list = verifiedFactsByCandidate.get(f.candidate_id as string) ?? [];
      list.push({ fact_type: f.fact_type as string, note: f.note as string | null });
      verifiedFactsByCandidate.set(f.candidate_id as string, list);
    }
  } catch (err) {
    console.error("Fetching candidate_verified_facts failed for mandate match", mandateId, err);
  }

  // Lightweight fact sheet -- deliberately drops the heaviest fields (full
  // resume excerpt, self-assessment write-ups, recruiter scorecard, prior
  // AI summary) in favor of the compact talent_micro_index, so 150
  // candidates fit in roughly the token budget 60 used to need. skills/
  // skill_inventory are kept (already compact, and still cover
  // language/certification-type must-haves the micro-index doesn't) so
  // clause-level checking doesn't lose too much fidelity.
  const factSheets = shortlist.map((c) => ({
    candidate_id: c.id,
    name: c.full_name,
    current_role: c.current_job_title,
    current_employer: c.current_employer,
    category: c.category,
    primary_sub_domain: c.sub_domain,
    secondary_sub_domains: c.secondary_sub_domains,
    // Whether this candidate is tagged into the SAME practice this mandate
    // belongs to (mandates.practice_id), and whether their seniority band
    // in that practice matches the mandate's target band -- explicit
    // signal for the model to weigh positively, since this is exactly the
    // "warm, prequalified practice pool" reuse the practice taxonomy exists
    // to support.
    in_mandate_practice_pool: practiceSeniorityByCandidate.has(c.id),
    seniority_band_in_practice: practiceSeniorityByCandidate.get(c.id) ?? null,
    total_experience_years: c.total_experience_years,
    location: c.current_location,
    open_to_relocation: c.open_to_relocation,
    notice_period: c.notice_period,
    expected_fixed_ctc_lakhs: c.expected_fixed_ctc,
    skills: c.skills,
    skill_inventory: c.skill_inventory,
    current_industry: c.current_industry,
    other_industries_worked_in: (c.industries as string[] | null)?.filter((i) => i !== c.current_industry),
    talent_micro_index: c.talent_micro_index,
    recruiter_verified_facts: verifiedFactsByCandidate.get(c.id) ?? [],
  }));

const calibrationBlock =
    calibrationPositive.length + calibrationNegative.length === 0
      ? ""
      : `

Recruiter calibration for THIS mandate (learn from this, don't just re-derive fit from the JD alone):
- Candidates the recruiter has already accepted onto this mandate (shortlisted/submitted/interviewed/offered/placed) -- treat profiles resembling these as stronger signal than the raw must-haves suggest: ${JSON.stringify(calibrationPositive)}
- Candidates the recruiter has explicitly rejected for this mandate -- treat profiles resembling these as weaker signal, and factor in any stated rejection reason: ${JSON.stringify(calibrationNegative)}
Use these examples to calibrate what "good fit" actually means for this specific role and client, beyond what's written in the JD.`;

  // The recruiter's own must_haves (structured, one clause per array entry)
  // plus any one-off ad hoc criteria typed into the matching page's prompt
  // box for this run. Ad hoc text is free-form ("Punjabi language is must,
  // 5-9 years mandatory, B2C Sales mandatory") so Gemini is asked to split
  // it into the same atomic-clause shape as must_haves before evaluating --
  // every clause, from either source, gets the identical three-way
  // met/not_met/unclear treatment below.
  const extraCriteriaBlock = options?.extraCriteria?.trim()
    ? `\n- Additional ad hoc must-have requirements the recruiter typed in for THIS search only (split this into distinct atomic requirements yourself if it lists several things at once, then evaluate each exactly like a must-have below): ${JSON.stringify(options.extraCriteria.trim())}`
    : "";

  const prompt = `You are a sharp sales recruiter matching candidates from an existing candidate pool against one open mandate (job requisition). Score and rank ONLY the candidates given below -- never invent a candidate, employer, skill, or fact not present in their data.

Mandate:
- Role: ${m.role_title} at ${m.client_name}
- Category / sub-domain: ${m.category} / ${m.sub_domain}
- Target seniority band (if tagged): ${(m as { seniority_band?: string | null }).seniority_band ?? "not specified"}
- Location: ${m.city ?? "not specified"}
- Experience range: ${m.experience_min ?? "?"}-${m.experience_max ?? "?"} years
- Budget (fixed CTC, lakhs): up to ${m.budget_max ?? "not specified"}
- Job description: ${m.job_description ?? "(none provided)"}
- Must haves (hard requirements): ${JSON.stringify(m.must_haves ?? [])}
- Good to haves (nice-to-haves): ${JSON.stringify(m.good_to_haves ?? [])}${extraCriteriaBlock}
${calibrationBlock}

Candidates to evaluate (JSON array). Each candidate includes their core profile fields, skills/skill_inventory, a compact "talent_micro_index" (core sales motion, normalized deal-size band, buyer personas sold to, verified quota attainment, and known disqualifiers -- treat this as reliable, pre-extracted signal, not something to second-guess), and "recruiter_verified_facts" -- durable, recruiter-confirmed signals about the candidate as a person (e.g. fact_type "job_hopping_flag" or "resume_claims_unverified") that are NOT specific to this mandate. Weigh recruiter_verified_facts as a real signal: "resume_claims_unverified" should make you more conservative about trusting resume-derived "met" verdicts for that candidate; "job_hopping_flag" or "location_inflexibility" should factor into domain_relevance/experience_fit and the overall reason, not be ignored. Full resume text is NOT included here for most candidates (that's what talent_micro_index/skill_inventory are for) -- if a specific requirement genuinely can't be assessed from what's given, mark it "unclear" rather than guessing:
${JSON.stringify(factSheets, null, 2)}

CRITICAL -- how to evaluate each must-have / good-to-have / ad hoc requirement, one clause at a time. This is the single most important instruction: for EVERY requirement, decide one of exactly three verdicts, and do not conflate them:
- "met": the candidate's data (any of profile fields, self-assessment, recruiter scorecard, resume text) POSITIVELY confirms this requirement. This includes confident INDIRECT inference, not just explicit statements -- e.g. if the mandate needs "enterprise SaaS sales experience" and the candidate's current_employer is a well-known enterprise SaaS company (Salesforce, Freshworks, Zoho, etc.) with a matching job title, that's a legitimate basis for "met" even if the resume never uses the phrase "enterprise SaaS" verbatim. When you do this, say so plainly in the evidence (e.g. "Inferred from employer (Salesforce) and title (Enterprise AE), not explicitly stated") and set "basis" to "inferred", so the recruiter can see it's an inference, not a direct quote. Set "basis" to "stated" only when the data says it directly.
- "not_met": the candidate's data ACTIVELY CONTRADICTS this requirement with a specific fact -- e.g. the mandate needs 5-9 years and this candidate has 2 or 14; the mandate needs B2C and the candidate's roles are all explicitly described as B2B selling. Give that specific contradicting fact as evidence and set "basis" to "stated". A requirement that is merely NOT MENTIONED is never "not_met": silence is "unclear", even when you would have expected to see it. Never mark "not_met" because something is absent from a profile or because you guessed from an employer name.
- "unclear": after genuinely trying to infer from employer name, job title, and overall profile shape (not just a literal keyword search), there is still no reasonable basis to call it either way. This is the fallback when guessing would be unfounded, not the default when a literal keyword is absent. Say so plainly in the evidence (e.g. "Not mentioned or inferable from profile/resume -- confirm on call"). An "unclear" must-have is something the recruiter will confirm on a call; it is a question, not a rejection.
Getting this three-way split right (met vs. not_met vs. unclear) matters more than the numeric score -- it's what lets a recruiter trust the tool enough to call a borderline candidate instead of skipping them.

MUST-HAVES ARE A HARD FILTER, GOOD-TO-HAVES ARE BONUS-ONLY -- this is the second most important instruction:
- A must-have that is "not_met" means this candidate DOES NOT QUALIFY for this mandate: it is contradicted by their data. Still score and return these candidates (the recruiter should see near-misses), but do not describe them as a fit in "reason", and do not let a strong good-to-haves/experience/domain profile talk you into treating a contradicted must-have as a minor gap.
- A must-have that is "unclear" does NOT disqualify the candidate. It means "confirm this on a call". If no must-have is "not_met" but some are "unclear", the candidate is still worth a call: say in "reason" which specific points to confirm, and do not call them a confirmed fit until those are settled.
- A good-to-have that is "not_met" or "unclear" must NEVER count against the candidate -- it simply contributes nothing. Only a "met" good-to-have adds anything. Do not lower a candidate's score, reasoning, or recommendation because a good-to-have wasn't found; that's not what it's for.

${
  options?.scoreAllProvided
    ? `Every single candidate listed above is already on this mandate's pipeline -- the recruiter added them and wants to know how each one actually scores, not a filtered "worth suggesting" subset. Return one object for EVERY candidate_id given, with no exceptions, even a weak or clearly irrelevant fit: give it an honest low score and say why in "reason" rather than omitting it.`
    : `For EACH candidate, decide if they are worth surfacing to the recruiter at all. Include both full matches (every must-have "met") and close near-misses (strong otherwise, but failing one must-have) so the recruiter can see who's actually qualified versus who's worth a second look -- omit only genuinely weak/irrelevant candidates.`
}

SCORE FORMULA -- the overall score must be explainable, not a vibe. Compute it from four named components, each 0-100, so a recruiter can see exactly why a candidate landed where they did:
- must_haves_fit (weight ~50%): 100 if EVERY must-have is "met". If ANY must-have is "not_met", this component must be 0 (a contradicted requirement is a hard stop). If none is "not_met" but some are "unclear", use 40 + 50 x (met must-haves / total must-haves), rounded: never 100 until the unclear ones are confirmed, and never 0 just because something was not mentioned.
- good_to_haves_fit (weight ~10%): proportion of good-to-haves that are "met" (0 if none are -- never negative, never penalized, purely a bonus for what's confirmed present).
- experience_fit (weight ~20%): how well total_experience_years sits inside the mandate's experience range (100 if comfortably inside; lower the further outside).
- domain_relevance (weight ~20%): how well category/sub-domain/industry/skill_inventory align with the mandate's category/sub-domain, independent of the must-have checklist. If "in_mandate_practice_pool" is true, this candidate has been explicitly tagged by a recruiter into the SAME practice this mandate belongs to -- treat that as a strong positive signal for domain_relevance; if "seniority_band_in_practice" also matches the mandate's target seniority band, that's an even stronger signal this candidate is exactly the kind of profile this mandate is looking for.
Compute "score" as approximately the weighted sum of these four (round to nearest integer), then nudge it slightly using the recruiter calibration signal if provided above. Report the four components themselves so the math is auditable, not just the final number.

Return ONLY a JSON array (no markdown fence, no commentary), one object per included candidate, each with exactly these keys:
- "candidate_id": copy exactly from the input.
- "score": integer 0-100, per the SCORE FORMULA above.
- "score_breakdown": object {"must_haves_fit": <0-100>, "good_to_haves_fit": <0-100>, "experience_fit": <0-100>, "domain_relevance": <0-100>, "notes": "<one or two sentences on what specifically pulled the score up or down, referencing the actual gap -- e.g. 'Capped by one not_met must-have (language) and experience 1 year below range; strong domain match otherwise.'>"}.
- "reason": one tight sentence a recruiter would say explaining why this candidate is worth considering (or notable caveat), grounded in specific facts, not generic praise.
- "must_haves": array of objects, one per must-have clause (mandate's own must_haves, in order, followed by any ad hoc clauses you split out of the extra criteria text) -- each object is exactly {"requirement": "<the clause text>", "status": "met" | "not_met" | "unclear", "basis": "stated" | "inferred", "evidence": "<short grounding note, or 'Not mentioned in profile or resume -- confirm on call' for unclear>"}.
- "good_to_haves": array of objects in the same {"requirement", "status", "basis", "evidence"} shape, one per good-to-have clause.

Sort the array by score descending. ${
    options?.scoreAllProvided
      ? `Include every candidate given above -- do not cap or omit any.`
      : `Include at most ${options?.maxResults ?? 20} candidates.`
  }`;

  // Multi-provider fallback (Gemini -> Groq -> Mistral, see ai-providers.ts)
  // instead of only retrying different Gemini model names -- a Gemini
  // free-tier quota exhaustion no longer stalls matching entirely as long
  // as GROQ_API_KEY/MISTRAL_API_KEY are configured.
  try {
    {
      const { text: raw } = await generateTextWithFallback(prompt);
      const parsed = parseJsonArray(raw);
      if (!parsed) {
        console.error("Mandate match: unparseable AI response (first 500 chars):", raw.slice(0, 500));
        throw new Error("Could not parse AI response as JSON");
      }

      const nameById = new Map(shortlist.map((c) => [c.id, c.full_name]));
      const rowById = new Map(shortlist.map((c) => [c.id, c]));
      const { weights: outcomeWeights } = await getLatestOutcomeWeights(supabase);

      function normalizeBreakdown(raw: unknown): ScoreBreakdown | null {
        if (!raw || typeof raw !== "object") return null;
        const b = raw as Record<string, unknown>;
        const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : 0);
        return {
          must_haves_fit: num(b.must_haves_fit),
          good_to_haves_fit: num(b.good_to_haves_fit),
          experience_fit: num(b.experience_fit),
          domain_relevance: num(b.domain_relevance),
          notes: typeof b.notes === "string" ? b.notes : "",
        };
      }

      function normalizeChecks(raw: unknown): RequirementCheck[] {
        if (!Array.isArray(raw)) return [];
        return raw
          .filter((item): item is { requirement?: unknown; status?: unknown; evidence?: unknown; basis?: unknown } => !!item && typeof item === "object")
          .map((item) => {
            let status = (item.status === "met" || item.status === "not_met" ? item.status : "unclear") as RequirementStatus;
            let evidence = typeof item.evidence === "string" ? item.evidence : "";
            const basis = parseBasis(item.basis, evidence);
            // A "no" must rest on a stated, contradicting fact. A "no" that is
            // only inferred (or that doesn't say what it rests on) is a guess,
            // so it becomes "confirm on call" instead of ruling the person out.
            if (status === "not_met" && basis !== "stated") {
              status = "unclear";
              evidence = `Not confirmed (AI guessed a mismatch): ${evidence}`.trim();
            }
            return {
              requirement: typeof item.requirement === "string" ? item.requirement : "",
              status,
              evidence,
              basis: status === "unclear" ? null : basis,
            };
          })
          .filter((c) => c.requirement.length > 0);
      }

      const aiMatches: CandidateMatch[] = (
        parsed as unknown as {
          candidate_id: string;
          score?: number;
          score_breakdown?: unknown;
          reason?: string;
          must_haves?: unknown;
          good_to_haves?: unknown;
        }[]
      )
        .filter((row) => nameById.has(row.candidate_id))
        // The prompt's "include at most N" is an instruction, not an
        // enforced limit -- Gemini has been observed listing the same
        // candidate_id more than once. Dedupe here, at the source, so
        // every caller (Matching Workspace, Score pipeline, etc.) gets a
        // clean one-row-per-candidate result without each having to
        // defend against it separately.
        .filter((row, i, arr) => arr.findIndex((r) => r.candidate_id === row.candidate_id) === i)
        .map((row) => {
          const candidateRow = rowById.get(row.candidate_id);
          const breakdown = normalizeBreakdown(row.score_breakdown);
          const mustHavesChecked = normalizeChecks(row.must_haves);
          return {
            candidate_id: row.candidate_id,
            full_name: nameById.get(row.candidate_id) ?? "Unknown",
            score: typeof row.score === "number" ? row.score : 0,
            score_breakdown: breakdown,
            outcome_adjusted_score: outcomeAdjustedScore(breakdown, outcomeWeights),
            embedding_similarity: similarityById.get(row.candidate_id) ?? null,
            reason: row.reason ?? "",
            must_haves: mustHavesChecked,
            good_to_haves: normalizeChecks(row.good_to_haves),
            meets_all_must_haves: summarizeMustHaves(mustHavesChecked).meetsAll,
            qualifies: summarizeMustHaves(mustHavesChecked).qualifies,
            to_confirm: summarizeMustHaves(mustHavesChecked).toConfirm,
            // Sourced directly from the candidate's own row, never the LLM --
            // exact and lets the match card itself flag "no AI summary yet"
            // or show stability without a click into the profile.
            stability_score: candidateRow?.stability_score ?? null,
            has_ai_summary: !!candidateRow?.ai_summary,
            current_job_title: candidateRow?.current_job_title ?? null,
            current_employer: candidateRow?.current_employer ?? null,
            current_location: candidateRow?.current_location ?? null,
            total_experience_years: candidateRow?.total_experience_years ?? null,
            expected_fixed_ctc: candidateRow?.expected_fixed_ctc ?? null,
            notice_period: candidateRow?.notice_period ?? null,
            pay_check: candidateRow ? implausiblePay(candidateRow.expected_fixed_ctc ?? candidateRow.current_fixed_ctc, candidateRow.total_experience_years) : null,
          };
        })
        // Primary sort: how many hard must-haves are actually confirmed met
        // (this is what the recruiter asked for -- "3/3 matched" candidates
        // should surface above a higher-score candidate who's missing one),
        // then by outcome_adjusted_score as the tiebreaker within the same
        // match count -- identical to sorting by raw score until enough
        // resolved pipeline outcomes exist to move the weights away from the
        // fixed 50/10/20/20 default (see lib/outcome-weights.ts).
        .sort((a, b) => {
          if (matchTier(a.must_haves) !== matchTier(b.must_haves)) return matchTier(a.must_haves) - matchTier(b.must_haves);
          const metA = a.must_haves.filter((c) => c.status === "met").length;
          const metB = b.must_haves.filter((c) => c.status === "met").length;
          if (metB !== metA) return metB - metA;
          return (b.outcome_adjusted_score ?? b.score) - (a.outcome_adjusted_score ?? a.score);
        });

      // Anything a recruiter has already confirmed on a call overrides the AI's read.
      const confirmed = applyConfirmations(aiMatches, await loadConfirmations(supabase, mandateId));
      const rated = applyProfileRatings(confirmed, await loadProfileRatings(supabase, confirmed.map((c) => c.candidate_id)), (id) => {
        const c = rowById.get(id);
        return !!c && sameArea(c, m);
      }).sort(byTierThenScore);
      // Over the role's budget is a miss, except when re-scoring people already in the pipeline.
      const keepAll = !!options?.includeAlreadyLinked || !!(options?.candidateIdsOverride && options.candidateIdsOverride.length > 0);
      const clientKeys = keepAll ? [] : await clientNameKeys(supabase, m);
      let leftOutAtClient = 0;
      const withoutClientStaff = keepAll ? rated : rated.filter((r) => { const row = rowById.get(r.candidate_id); if (row && worksAtClient(row.current_employer, clientKeys)) { leftOutAtClient++; return false; } return true; });
      const matches = keepAll ? withoutClientStaff : withoutClientStaff.filter((r) => { const row = rowById.get(r.candidate_id); return !row || !overBudget(row, m.budget_max); });
      const leftOutOverBudget = withoutClientStaff.length - matches.length;

      const requirementsChecked = [
        ...((m.must_haves as string[] | null) ?? []),
        ...(matches[0]?.must_haves.map((c) => c.requirement).filter((r) => !((m.must_haves as string[] | null) ?? []).includes(r)) ?? []),
      ];

      return { ok: true, matches, scanned: candidates.length, calibration, requirementsChecked, leftOut: { overBudget: leftOutOverBudget, atClient: leftOutAtClient } };
    }
  } catch (err) {
    console.error("Candidate matching failed on every configured AI provider", err);
    const message =
      err instanceof Error
        ? `AI candidate matching failed on every configured provider. ${err.message}`
        : "AI candidate matching failed. Please try again.";
    return { ok: false, status: 500, error: message };
  }
}

// ---------------------------------------------------------------------
// Deterministic matcher -- zero AI calls. This is what closes the loop on
// the "candidate memory" the AI passport/skill-inventory/talent-micro-index
// pipeline already builds once per candidate (see ai-passport.ts): instead
// of re-asking Gemini to judge fit against a mandate from scratch on every
// single page view/click (the actual source of the app's Gemini-quota
// pressure -- candidate profiling is cached and hash-gated, but matching
// never was), this scores directly off that already-durable, already-cached
// data using rules, not a live model call. It's the DEFAULT path for the
// Matching Workspace; matchCandidatesForMandate (AI-scored, above) becomes
// an opt-in "Get AI Read" pass a recruiter can run on a short, already-
// filtered list of finalists when a clause genuinely needs judgment a rule
// can't make (free-text ad hoc criteria, subtle resume-vs-checklist calls).
//
// Deliberately conservative on the met/not_met/unclear split: a clause is
// only ever marked "not_met" when there's a confident, structured
// contradiction (a parsed number outside a parsed range, an explicit
// B2B/B2C mismatch against the candidate's own category). Everything a
// keyword search can't confidently resolve is "unclear", never "not_met"
// -- a wrongly-skipped candidate is a worse failure mode here than a
// recruiter having to eyeball one extra "unclear" line, and that's the same
// philosophy the AI prompt above already encodes.
// ---------------------------------------------------------------------

const STOPWORDS = new Set([
  "the","a","an","and","or","of","in","on","to","for","with","is","are","must","should","preferred",
  "need","needs","needed","required","requirement","have","has","having","at","least","more","than",
  "years","year","yrs","experience","candidate","candidates","role","this","that","who","can","will",
  "mandatory","should","ideally","strong","good","excellent","working","knowledge","skills","skill",
]);

/**
 * Pay is a real limit, not a nudge: expecting more than 15% above the role's budget is a miss. Someone who has not
 * given an expected figure is judged on current pay, since nobody asks for less than they earn.
 */
function overBudget(c: { expected_fixed_ctc: number | null; current_fixed_ctc: number | null }, budgetMax: unknown): boolean {
  const cap = Number(budgetMax);
  if (!Number.isFinite(cap) || cap <= 0) return false;
  const pay = c.expected_fixed_ctc ?? c.current_fixed_ctc;
  return pay != null && Number(pay) > cap * 1.15;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length > 2 && !STOPWORDS.has(t));
}

function buildSearchableText(c: CandidateRow): string {
  return [
    c.current_job_title,
    c.current_employer,
    c.category,
    c.sub_domain,
    (c.secondary_sub_domains ?? []).join(" "),
    c.skills,
    c.skill_inventory ? JSON.stringify(c.skill_inventory) : "",
    c.talent_micro_index ? JSON.stringify(c.talent_micro_index) : "",
    c.current_industry,
    (c.industries ?? []).join(" "),
    c.segment_data ? JSON.stringify(c.segment_data) : "",
    c.self_assessment ? JSON.stringify(c.self_assessment) : "",
    // Bounded slice, not the full resume -- this is a keyword pass, not a
    // re-read of the whole document.
    c.resume_text ? c.resume_text.slice(0, 4000) : "",
  ]
    .filter(Boolean)
    .join(" \n ")
    .toLowerCase();
}

// Best-effort structured reads for the two clause types worth parsing
// numerically (years-of-experience and CTC/lakhs) -- everything else falls
// through to the keyword-overlap check below.
function parseYearsRange(clause: string): { min: number; max: number } | null {
  const rangeMatch = clause.match(/(\d+(?:\.\d+)?)\s*(?:-|to)\s*(\d+(?:\.\d+)?)\s*(?:years?|yrs?)/i);
  if (rangeMatch) return { min: Number(rangeMatch[1]), max: Number(rangeMatch[2]) };
  const plusMatch = clause.match(/(\d+(?:\.\d+)?)\s*\+\s*(?:years?|yrs?)/i);
  if (plusMatch) return { min: Number(plusMatch[1]), max: Infinity };
  const minMatch = clause.match(/(?:minimum|at least|min\.?)\s*(\d+(?:\.\d+)?)\s*(?:years?|yrs?)/i);
  if (minMatch) return { min: Number(minMatch[1]), max: Infinity };
  const bareMatch = clause.match(/(\d+(?:\.\d+)?)\s*(?:years?|yrs?)/i);
  if (bareMatch) return { min: Number(bareMatch[1]), max: Number(bareMatch[1]) };
  return null;
}

function evaluateClauseDeterministically(
  clause: string,
  candidate: CandidateRow,
  searchableText: string,
  structuredText?: string
): RequirementCheck {
  const trimmed = clause.trim();
  if (!trimmed) return { requirement: clause, status: "unclear", evidence: "Empty requirement." };

  // Numeric years-of-experience clause -- confident enough to call
  // not_met on a genuine out-of-range number.
  const yearsRange = parseYearsRange(trimmed);
  if (yearsRange && candidate.total_experience_years != null) {
    const y = candidate.total_experience_years;
    if (y >= yearsRange.min && y <= yearsRange.max) {
      return { requirement: clause, status: "met", basis: "stated", evidence: `Candidate has ${y} years experience, within the required range.` };
    }
    return { requirement: clause, status: "not_met", basis: "stated", evidence: `Candidate has ${y} years experience, outside the required range (${yearsRange.min}${yearsRange.max === Infinity ? "+" : `-${yearsRange.max}`}).` };
  }

  // Explicit B2B/B2C clause -- checked against the candidate's own
  // category/sub_domain/searchable text, which reliably encodes this.
  const wantsB2B = /\bb2b\b/i.test(trimmed);
  const wantsB2C = /\bb2c\b/i.test(trimmed);
  if (wantsB2B || wantsB2C) {
    const hasB2B = /\bb2b\b/i.test(searchableText);
    const hasB2C = /\bb2c\b/i.test(searchableText);
    if (wantsB2B && hasB2B && !hasB2C) return { requirement: clause, status: "met", basis: "stated", evidence: "Candidate's category/domain data is B2B." };
    if (wantsB2C && hasB2C && !hasB2B) return { requirement: clause, status: "met", basis: "stated", evidence: "Candidate's category/domain data is B2C." };
    // Seeing only the other label is not proof they never did this kind of
    // selling (an earlier job may have been B2C), so it is a question for the
    // call rather than a rejection.
    if (wantsB2B && hasB2C && !hasB2B) return { requirement: clause, status: "unclear", evidence: "Profile reads as B2C and shows no B2B -- confirm on call." };
    if (wantsB2C && hasB2B && !hasB2C) return { requirement: clause, status: "unclear", evidence: "Profile reads as B2B and shows no B2C -- confirm on call." };
    // Both, neither, or ambiguous -- don't guess.
  }

  // Sector and kind-of-selling requirements, read from what the profile and CV facts list (industries, titles,
  // employers, sales motion) with the words a CV would use for them: "education" also finds "EdTech" and "university".
  // Only fields the profile lists count here, not a passing mention in the CV text, so this stays precise.
  if (structuredText) {
    const items = anyOfItems(trimmed);
    if (items) {
      const hit = items.find((it) => {
        const t = termsFor(it);
        return t.length > 0 && textHasAny(structuredText, t);
      });
      if (hit) return { requirement: clause, status: "met", basis: "inferred", evidence: `Profile lists "${hit}" among the sectors or areas worked in.` };
    } else {
      // When the requirement is about a known idea (education, channel selling, SaaS...), only that idea has to show up.
      const concepts = conceptGroups(trimmed);
      const groups = concepts.length > 0 ? concepts : termGroups(trimmed);
      if (groups.length > 0 && groups.every((g) => textHasAny(structuredText, g))) {
        return { requirement: clause, status: "met", basis: "inferred", evidence: "Profile and CV facts list this (industries, titles, employers or sales motion), not stated word for word." };
      }
      // A sector or kind-of-selling ask is never confirmed by generic words ("sales", "strong", "management") sharing the text.
      if (concepts.length > 0) return { requirement: clause, status: "unclear", evidence: "Not shown in the profile or CV facts. Confirm on a call." };
    }
  }

  // Generic keyword-overlap fallback -- "met" only on strong overlap,
  // otherwise "unclear" (never a guessed "not_met" for free-text clauses
  // a keyword search can't confidently rule out).
  const clauseTokens = Array.from(new Set(tokenize(trimmed)));
  if (clauseTokens.length === 0) return { requirement: clause, status: "unclear", evidence: "Requirement has no checkable keywords -- confirm on call." };
  const hitCount = clauseTokens.filter((t) => searchableText.includes(t)).length;
  const overlap = hitCount / clauseTokens.length;
  if (overlap >= 0.6) {
    return { requirement: clause, status: "met", basis: "inferred", evidence: `Matched on profile/skill data (${hitCount}/${clauseTokens.length} key terms found), not stated word for word.` };
  }
  return { requirement: clause, status: "unclear", evidence: "Not confidently found in profile/skill data -- confirm on call." };
}

// Must-haves: 100 only when every clause is confirmed "met"; 0 if any clause
// is actively contradicted; in between (40-90) when nothing is contradicted
// but some are still "to confirm" -- an unmentioned requirement is a question
// for the call, not a reason to zero someone out.
function mustHaveFitScore(checks: RequirementCheck[]): number {
  if (checks.length === 0) return 100;
  const s = summarizeMustHaves(checks);
  if (s.notMet > 0) return 0; // a contradicted requirement is a hard stop
  if (s.toConfirm === 0) return 100; // everything confirmed
  // Nothing contradicted but some unconfirmed: partial credit, never full
  // until confirmed, never zero just because a CV didn't mention something.
  return Math.round(40 + 50 * (s.met / s.total));
}

// Good-to-haves are bonus-only: a "not_met"/"unclear" clause simply
// contributes nothing, it never drags the score down below the plain
// proportion of clauses actually confirmed "met". No cap, no floor beyond
// zero -- presence only ever helps, absence is neutral.
function goodToHaveFitScore(checks: RequirementCheck[]): number {
  if (checks.length === 0) return 100;
  const met = checks.filter((c) => c.status === "met").length;
  return Math.round((met / checks.length) * 100);
}

export async function matchCandidatesDeterministic(
  mandateId: string,
  supabase: SupabaseClient,
  options?: {
    extraCriteria?: string;
    candidateIdsOverride?: string[];
    includeAlreadyLinked?: boolean;
    maxResults?: number;
    scoreAllProvided?: boolean;
  }
): Promise<MatchMandateResult> {
  const { data: mandate, error: mandateError } = await supabase
    .from("mandates")
    .select(
      "id, role_title, client_id, client_name, category, sub_domain, sub_domains, city, budget_min, budget_max, experience_min, experience_max, job_description, jd_overview, jd_responsibilities, jd_candidate_profile, must_haves, good_to_haves, embedding, embedding_source_hash, practice_id, seniority_band"
    )
    .eq("id", mandateId)
    .single();

  if (mandateError || !mandate) {
    return { ok: false, status: 404, error: "Mandate not found" };
  }
  const m = mandate;

  const { data: existingLinks } = await supabase.from("candidate_mandate_links").select("candidate_id").eq("mandate_id", mandateId);
  const linkedIds = new Set((existingLinks ?? []).map((l) => l.candidate_id as string));

  const override = options?.candidateIdsOverride;
  let candidates: CandidateRow[];
  const similarityById = new Map<string, number>();
  const practiceSeniorityByCandidate = new Map<string, string>();

  if (override && override.length > 0) {
    const { data: overridePool, error: overrideError } = await supabase.from("candidates").select(SELECT_COLUMNS).in("id", override);
    if (overrideError) return { ok: false, status: 500, error: overrideError.message };
    candidates = options?.includeAlreadyLinked
      ? ((overridePool ?? []) as CandidateRow[])
      : ((overridePool ?? []) as CandidateRow[]).filter((c) => !linkedIds.has(c.id));
  } else {
    let query = supabase.from("candidates").select(SELECT_COLUMNS).neq("status", "awaiting_input").limit(400);
    if (mandate.category) query = query.eq("category", mandate.category);
    const { data: pool, error: poolError } = await query;
    if (poolError) return { ok: false, status: 500, error: poolError.message };
    candidates = ((pool ?? []) as CandidateRow[]).filter((c) => !linkedIds.has(c.id));

    if (mandate.practice_id) {
      const { data: practiceLinks } = await supabase.from("candidate_practices").select("candidate_id, seniority_band").eq("practice_id", mandate.practice_id);
      const existingIds = new Set(candidates.map((c) => c.id));
      const missingIds: string[] = [];
      for (const link of practiceLinks ?? []) {
        practiceSeniorityByCandidate.set(link.candidate_id as string, link.seniority_band as string);
        if (!linkedIds.has(link.candidate_id as string) && !existingIds.has(link.candidate_id as string)) missingIds.push(link.candidate_id as string);
      }
      if (missingIds.length > 0) {
        const { data: extraPracticeCandidates } = await supabase.from("candidates").select(SELECT_COLUMNS).in("id", missingIds).neq("status", "awaiting_input");
        for (const c of (extraPracticeCandidates ?? []) as CandidateRow[]) candidates.push(c);
      }
    }

    // Embedding similarity is already computed and cached per candidate
    // (embed-candidates cron) and per mandate (lazily, once, hash-gated) --
    // reusing it here for domain_relevance/recall costs nothing extra.
    try {
      const mandateEmbedding = await ensureMandateEmbedding(
        {
          id: mandate.id,
          role_title: mandate.role_title,
          category: mandate.category,
          sub_domain: mandate.sub_domain,
          sub_domains: (mandate as { sub_domains?: string[] | null }).sub_domains ?? null,
          job_description: mandate.job_description,
          jd_overview: (mandate as { jd_overview?: string | null }).jd_overview ?? null,
          jd_responsibilities: (mandate as { jd_responsibilities?: string | null }).jd_responsibilities ?? null,
          jd_candidate_profile: (mandate as { jd_candidate_profile?: string | null }).jd_candidate_profile ?? null,
          must_haves: mandate.must_haves as string[] | null,
          good_to_haves: mandate.good_to_haves as string[] | null,
          embedding_source_hash: (mandate as { embedding_source_hash?: string | null }).embedding_source_hash ?? null,
        },
        supabase
      );
      if (mandateEmbedding) {
        const { data: semanticMatches } = await supabase.rpc("match_candidates", { query_embedding: mandateEmbedding, match_count: 150 });
        const existingIds = new Set(candidates.map((c) => c.id));
        const newIds: string[] = [];
        for (const sm of (semanticMatches ?? []) as { id: string; status: string; similarity: number }[]) {
          if (linkedIds.has(sm.id) || sm.status === "awaiting_input") continue;
          similarityById.set(sm.id, sm.similarity);
          if (!existingIds.has(sm.id)) newIds.push(sm.id);
        }
        if (newIds.length > 0) {
          const { data: extra } = await supabase.from("candidates").select(SELECT_COLUMNS).in("id", newIds);
          for (const c of (extra ?? []) as CandidateRow[]) candidates.push(c);
        }
      }
    } catch (err) {
      // Best-effort recall -- embedding lookup failing (e.g. Gemini embed
      // quota, see embeddings.ts) should degrade to category/practice-only
      // recall, never block the deterministic path entirely.
      console.error("Embedding-based recall failed for deterministic mandate match", mandateId, err);
    }
  }

  if (candidates.length === 0) {
    return { ok: true, matches: [], scanned: 0, calibration: { positive: 0, negative: 0 }, requirementsChecked: (m.must_haves as string[] | null) ?? [] };
  }

  const extraClauses = (options?.extraCriteria ?? "")
    .split(/[\n;]|(?:,(?=\s*[A-Z]))/)
    .map((s) => s.trim())
    .filter(Boolean);
  const mustHaveClauses = [...((m.must_haves as string[] | null) ?? []), ...extraClauses];
  const goodToHaveClauses = (m.good_to_haves as string[] | null) ?? [];

  const { weights: outcomeWeights } = await getLatestOutcomeWeights(supabase);

  // A light read of each CV: the industries worked in and the sales motion. Small, and far fuller than the profile columns.
  const factsText = new Map<string, string>();
  for (let i = 0; i < candidates.length; i += 200) {
    const { data: rows } = await supabase.from("candidate_cv_facts").select("candidate_id, industries:facts->industries, sales:facts->sales").in("candidate_id", candidates.slice(i, i + 200).map((c) => c.id));
    for (const r of (rows ?? []) as { candidate_id: string; industries: unknown; sales: unknown }[]) factsText.set(r.candidate_id, `${JSON.stringify(r.industries ?? "")} ${JSON.stringify(r.sales ?? "")}`);
  }
  const overBudgetIds = new Set<string>();

  const matches: CandidateMatch[] = candidates.map((c) => {
    const facts = factsText.get(c.id) ?? "";
    const searchableText = `${buildSearchableText(c)} \n ${facts.toLowerCase()}`;
    const structuredText = [c.current_job_title, c.current_employer, c.category, c.sub_domain, (c.secondary_sub_domains ?? []).join(" "), c.skills, c.current_industry, (c.industries ?? []).join(" "), facts].filter(Boolean).join(" \n ").toLowerCase();
    const mustHaveChecks = mustHaveClauses.map((clause) => evaluateClauseDeterministically(clause, c, searchableText, structuredText));
    const goodToHaveChecks = goodToHaveClauses.map((clause) => evaluateClauseDeterministically(clause, c, searchableText, structuredText));
    if (overBudget(c, m.budget_max)) overBudgetIds.add(c.id);

    const must_haves_fit = mustHaveFitScore(mustHaveChecks);
    const good_to_haves_fit = goodToHaveFitScore(goodToHaveChecks);
    const mustSummary = summarizeMustHaves(mustHaveChecks);
    const meets_all_must_haves = mustSummary.meetsAll;

    let experience_fit = 60; // neutral default when either side lacks data
    if (m.experience_min != null && m.experience_max != null && c.total_experience_years != null) {
      if (c.total_experience_years >= m.experience_min && c.total_experience_years <= m.experience_max) {
        experience_fit = 100;
      } else {
        const gap = c.total_experience_years < m.experience_min ? m.experience_min - c.total_experience_years : c.total_experience_years - m.experience_max;
        experience_fit = Math.max(0, 100 - gap * 20);
      }
    }

    let domain_relevance = 40; // neutral default
    const similarity = similarityById.get(c.id) ?? null;
    if (similarity != null) domain_relevance = Math.round(similarity * 100);
    if (m.sub_domain && c.sub_domain === m.sub_domain) domain_relevance = Math.max(domain_relevance, 85);
    if (m.sub_domain && c.secondary_sub_domains?.includes(m.sub_domain)) domain_relevance = Math.max(domain_relevance, 65);
    const inPracticePool = practiceSeniorityByCandidate.has(c.id);
    if (inPracticePool) {
      domain_relevance = Math.max(domain_relevance, 80);
      if ((m as { seniority_band?: string | null }).seniority_band && practiceSeniorityByCandidate.get(c.id) === (m as { seniority_band?: string | null }).seniority_band) {
        domain_relevance = Math.max(domain_relevance, 92);
      }
    }
    domain_relevance = Math.min(100, domain_relevance);

    const score = Math.round(must_haves_fit * 0.5 + good_to_haves_fit * 0.1 + experience_fit * 0.2 + domain_relevance * 0.2);

    const metCount = mustHaveChecks.filter((r) => r.status === "met").length;
    const notMetCount = mustHaveChecks.filter((r) => r.status === "not_met").length;
    const unclearCount = mustHaveChecks.filter((r) => r.status === "unclear").length;
    const reasonParts: string[] = [];
    if (mustHaveClauses.length > 0) reasonParts.push(`${metCount}/${mustHaveClauses.length} must-haves confirmed${notMetCount ? `, ${notMetCount} not met` : ""}${unclearCount ? `, ${unclearCount} unclear` : ""}`);
    if (inPracticePool) reasonParts.push("tagged into this mandate's practice pool");
    if (similarity != null) reasonParts.push(`${Math.round(similarity * 100)}% profile similarity to this mandate`);
    const reason = (reasonParts.join("; ") || "Deterministic domain/experience match") + " -- rule-based, not AI-judged.";

    const breakdown: ScoreBreakdown = {
      must_haves_fit,
      good_to_haves_fit,
      experience_fit: Math.round(experience_fit),
      domain_relevance,
      notes: "Computed deterministically from skill inventory, talent micro-index, practice tags, and embedding similarity -- no AI call. Use \"Get AI Read\" for nuanced judgment on ambiguous clauses.",
    };

    return {
      candidate_id: c.id,
      full_name: c.full_name,
      score,
      score_breakdown: breakdown,
      outcome_adjusted_score: outcomeAdjustedScore(breakdown, outcomeWeights),
      embedding_similarity: similarity,
      reason,
      must_haves: mustHaveChecks,
      good_to_haves: goodToHaveChecks,
      meets_all_must_haves,
      qualifies: mustSummary.qualifies,
      to_confirm: mustSummary.toConfirm,
      stability_score: c.stability_score ?? null,
      has_ai_summary: !!c.ai_summary,
      current_job_title: c.current_job_title ?? null,
      current_employer: c.current_employer ?? null,
      current_location: c.current_location ?? null,
      total_experience_years: c.total_experience_years ?? null,
      expected_fixed_ctc: c.expected_fixed_ctc ?? null,
      notice_period: c.notice_period ?? null,
      pay_check: implausiblePay(c.expected_fixed_ctc ?? c.current_fixed_ctc, c.total_experience_years),
    };
  });

  const confirmedMatches = applyConfirmations(matches, await loadConfirmations(supabase, mandateId));
  const scoreEveryone = !!options?.scoreAllProvided || !!(options?.candidateIdsOverride && options.candidateIdsOverride.length > 0);
  // Over the budget counts as a miss, except when scoring people who are already in the pipeline.
  // The client's own staff are never suggested for the client's role, whatever else fits.
  const clientKeys = scoreEveryone ? [] : await clientNameKeys(supabase, m);
  const atClientIds = new Set(candidates.filter((c) => worksAtClient(c.current_employer, clientKeys)).map((c) => c.id));
  const notClientStaff = scoreEveryone ? confirmedMatches : confirmedMatches.filter((r) => !atClientIds.has(r.candidate_id));
  const leftOutAtClient = confirmedMatches.length - notClientStaff.length;
  const withinBudget = scoreEveryone ? notClientStaff : notClientStaff.filter((r) => !overBudgetIds.has(r.candidate_id));
  const leftOutOverBudget = notClientStaff.length - withinBudget.length;
  const filtered = options?.scoreAllProvided ? withinBudget : withinBudget.filter((r) => r.score >= 35 || practiceSeniorityByCandidate.has(r.candidate_id));

  // Ratings are applied after the cut-off so a weak profile is demoted, not silently dropped.
  const candidateById = new Map(candidates.map((c) => [c.id, c]));
  const rated = applyProfileRatings(filtered, await loadProfileRatings(supabase, filtered.map((r) => r.candidate_id)), (id) => {
    const c = candidateById.get(id);
    return !!c && sameArea(c, m);
  });
  const sorted = rated.sort(byTierThenScore);

  const capped = options?.scoreAllProvided ? sorted : sorted.slice(0, options?.maxResults ?? 30);

  return { ok: true, matches: capped, scanned: candidates.length, calibration: { positive: 0, negative: 0 }, requirementsChecked: mustHaveClauses, leftOut: { overBudget: leftOutOverBudget, atClient: leftOutAtClient } };
}

// ---------------------------------------------------------------------
// Free-text global candidate search ("prompt window") -- distinct from
// matchCandidatesForMandate above: there's no mandate/JD to prefilter or
// score against, just a recruiter's own plain-English ask (e.g. "B2B SaaS
// AEs in Bangalore, 4-7 years, currently hunting not farming"). Kept as a
// separate, deliberately lighter function rather than bolting a "no
// mandate" branch onto matchCandidatesForMandate -- there's no calibration
// data, no must-have clause checklist, and no mandate embedding to recall
// against, so most of that function's machinery doesn't apply here.
// ---------------------------------------------------------------------

export type PromptSearchMatch = {
  candidate_id: string;
  full_name: string;
  score: number;
  reason: string;
  current_job_title: string | null;
  current_employer: string | null;
  current_location: string | null;
  total_experience_years: number | null;
  category: string | null;
  sub_domain: string | null;
  practices: { name: string; seniority_band: string }[];
  resume_file_url: string | null;
};

export type PromptSearchResult =
  | { ok: true; matches: PromptSearchMatch[]; scanned: number }
  | { ok: false; status: number; error: string };

type PromptCandidateRow = {
  id: string;
  full_name: string;
  current_job_title: string | null;
  current_employer: string | null;
  category: string | null;
  sub_domain: string | null;
  secondary_sub_domains: string[] | null;
  total_experience_years: number | null;
  current_location: string | null;
  open_to_relocation: string | null;
  notice_period: string | null;
  expected_fixed_ctc: number | null;
  skills: string | null;
  current_industry: string | null;
  industries: string[] | null;
  talent_micro_index: Record<string, unknown> | null;
  ai_summary: string | null;
  resume_file_url: string | null;
};

const PROMPT_SELECT_COLUMNS =
  "id, full_name, current_job_title, current_employer, category, sub_domain, secondary_sub_domains, total_experience_years, current_location, open_to_relocation, notice_period, expected_fixed_ctc, skills, current_industry, industries, talent_micro_index, ai_summary, resume_file_url";

export async function matchCandidatesForPrompt(
  prompt: string,
  supabase: SupabaseClient,
  // practiceId: when set, deterministically scopes the ENTIRE evaluated pool
  // to candidates tagged into that practice (via candidate_practices) --
  // bypassing the semantic/recency recall pools below entirely, since a
  // recruiter picking a practice from the dropdown wants a hard, complete
  // filter, not "whichever practice-tagged candidates happened to also be
  // in the top-250-most-recent or the semantic recall". This is what makes
  // the prompt search actually practice-aware/discoverable, rather than
  // relying on the AI to infer practice membership from prose it never sees.
  options?: { maxResults?: number; practiceId?: string }
): Promise<PromptSearchResult> {
  const trimmed = prompt.trim();
  if (!trimmed) return { ok: false, status: 400, error: "Prompt is required" };

  if (!process.env.GEMINI_API_KEY && !process.env.GROQ_API_KEY && !process.env.MISTRAL_API_KEY) {
    return { ok: false, status: 503, error: "AI search is not configured yet (set GEMINI_API_KEY, GROQ_API_KEY, or MISTRAL_API_KEY on the server)." };
  }

  // Recall pool: semantic recall via the prompt's own embedding, unioned
  // with a fallback pool of candidates that don't have an embedding yet
  // (embeddings are still being backfilled across the historical candidate
  // base -- see embed-candidates cron). This used to be semantic top-150
  // union'd with the 250 MOST RECENTLY UPDATED candidates regardless of
  // embedding status, which silently capped "scanned" around 250-400 no
  // matter how many candidates actually exist or how specific the prompt
  // was -- reported live as "again scanned 264 candidates only" despite
  // the database having ~1000 active candidates and 832 of them already
  // embedded. Fixed by: (1) raising match_count well above the current
  // embedded-candidate count so semantic recall can surface any embedded
  // candidate, not just the top 150 by cosine distance, and (2) scoping
  // the fallback pool specifically to profile_embedding IS NULL (a real
  // supplement for the embedding gap) instead of a blanket recency
  // ordering that mostly just re-covered the same candidates semantic
  // recall would have found anyway.
  const poolById = new Map<string, PromptCandidateRow>();
  const similarityById = new Map<string, number>();

  // Practice filter: deterministically restrict to exactly this practice's
  // candidate_practices membership. Short-circuits the semantic/recency
  // recall below entirely -- see the option's doc comment above.
  let practiceRestrictedIds: string[] | null = null;
  if (options?.practiceId) {
    const { data: practiceLinks } = await supabase
      .from("candidate_practices")
      .select("candidate_id")
      .eq("practice_id", options.practiceId);
    practiceRestrictedIds = Array.from(new Set((practiceLinks ?? []).map((l) => l.candidate_id as string)));
    if (practiceRestrictedIds.length === 0) return { ok: true, matches: [], scanned: 0 };
    const { data: rows, error: practicePoolError } = await supabase
      .from("candidates")
      .select(PROMPT_SELECT_COLUMNS)
      .in("id", practiceRestrictedIds)
      .neq("status", "awaiting_input");
    if (practicePoolError) return { ok: false, status: 500, error: practicePoolError.message };
    for (const r of (rows ?? []) as PromptCandidateRow[]) poolById.set(r.id, r);
  } else {
  try {
    const { generateEmbedding } = await import("@/lib/embeddings");
    const promptEmbedding = await generateEmbedding(trimmed);
    if (promptEmbedding) {
      const { data: semanticMatches } = await supabase.rpc("match_candidates", {
        query_embedding: promptEmbedding,
        // Comfortably above the total embedded-candidate count so this
        // reaches every candidate with an embedding, ranked by relevance,
        // rather than an arbitrary top-150 cutoff that made "scanned"
        // plateau well below the real candidate count.
        match_count: 1000,
      });
      const ids = ((semanticMatches ?? []) as { id: string; similarity: number }[])
        .filter((m) => m.id)
        .map((m) => {
          similarityById.set(m.id, m.similarity);
          return m.id;
        });
      if (ids.length > 0) {
        const { data: rows } = await supabase.from("candidates").select(PROMPT_SELECT_COLUMNS).in("id", ids);
        for (const r of (rows ?? []) as PromptCandidateRow[]) poolById.set(r.id, r);
      }
    }
  } catch (err) {
    console.error("Semantic recall failed for prompt search", err);
  }

  // No-embedding-yet fallback -- catches candidates semantic recall
  // structurally cannot reach (profile_embedding IS NULL), so a query
  // still surfaces them even before the backfill cron gets to them.
  // Bounded well above the current not-yet-embedded count as a sanity
  // ceiling, not as a de facto scan cap the way the old recency-based
  // pool was.
  const { data: recentPool, error: poolError } = await supabase
    .from("candidates")
    .select(PROMPT_SELECT_COLUMNS)
    .neq("status", "awaiting_input")
    .is("profile_embedding", null)
    .order("updated_at", { ascending: false })
    .limit(500);
  if (poolError) return { ok: false, status: 500, error: poolError.message };
  for (const r of (recentPool ?? []) as PromptCandidateRow[]) {
    if (!poolById.has(r.id)) poolById.set(r.id, r);
  }
  }

  const candidates = Array.from(poolById.values());
  if (candidates.length === 0) return { ok: true, matches: [], scanned: 0 };

  // Trim to a sane token budget: semantically-recalled candidates first
  // (already the most relevant), then most-recent as filler.
  const shortlist = candidates
    .sort((a, b) => (similarityById.get(b.id) ?? 0) - (similarityById.get(a.id) ?? 0))
    .slice(0, 200);

  // Practice tags for the whole shortlist, batched in one join -- gives the
  // AI explicit "this candidate is tagged SaaS Sales / Director" signal
  // instead of it having to infer practice membership from category/
  // sub_domain prose, and lets the reason text reference practice fit.
  const shortlistIds = shortlist.map((c) => c.id);
  const practicesByCandidateId = new Map<string, { name: string; seniority_band: string }[]>();
  if (shortlistIds.length > 0) {
    const { data: practiceRows } = await supabase
      .from("candidate_practices")
      .select("candidate_id, seniority_band, practices(name)")
      .in("candidate_id", shortlistIds);
    for (const row of practiceRows ?? []) {
      const practiceName = (row.practices as unknown as { name: string } | null)?.name;
      if (!practiceName) continue;
      const list = practicesByCandidateId.get(row.candidate_id as string) ?? [];
      list.push({ name: practiceName, seniority_band: row.seniority_band as string });
      practicesByCandidateId.set(row.candidate_id as string, list);
    }
  }

  const factSheets = shortlist.map((c) => ({
    candidate_id: c.id,
    name: c.full_name,
    current_role: c.current_job_title,
    current_employer: c.current_employer,
    category: c.category,
    primary_sub_domain: c.sub_domain,
    secondary_sub_domains: c.secondary_sub_domains,
    practices: practicesByCandidateId.get(c.id) ?? [],
    total_experience_years: c.total_experience_years,
    location: c.current_location,
    open_to_relocation: c.open_to_relocation,
    notice_period: c.notice_period,
    expected_fixed_ctc_lakhs: c.expected_fixed_ctc,
    skills: c.skills,
    current_industry: c.current_industry,
    other_industries_worked_in: (c.industries as string[] | null)?.filter((i) => i !== c.current_industry),
    talent_micro_index: c.talent_micro_index,
    has_ai_summary: !!c.ai_summary,
  }));

  const genPrompt = `You are a sharp sales recruiter searching an existing candidate database using a free-text request typed by a recruiter -- there is no job requisition attached, just their own words. Score and rank ONLY the candidates given below -- never invent a candidate, employer, skill, or fact not present in their data.

Recruiter's request (verbatim): ${JSON.stringify(trimmed)}

Candidates to evaluate (JSON array):
${JSON.stringify(factSheets, null, 2)}

For EACH candidate, decide if they are a genuine, defensible match for the request. Only include candidates worth surfacing -- omit weak/irrelevant candidates entirely rather than padding the list. If the request implies a hard constraint (e.g. a specific city, an experience range, "must currently be doing X"), treat a clear violation of that constraint as disqualifying unless the candidate is otherwise an exceptionally strong fit, in which case include them but say so plainly in "reason".

Return ONLY a JSON array (no markdown fence, no commentary), one object per included candidate, each with exactly these keys:
- "candidate_id": copy exactly from the input.
- "score": integer 0-100, how well this candidate matches the request.
- "reason": one tight sentence a recruiter would say explaining why this candidate matches (or a caveat), grounded in specific facts from their data, not generic praise.

Sort the array by score descending. Include at most ${options?.maxResults ?? 25} candidates.`;

  try {
    const { text: raw } = await generateTextWithFallback(genPrompt);
    const parsed = parseJsonArray(raw) as unknown as { candidate_id: string; score?: number; reason?: string }[] | null;
    if (!parsed) {
      console.error("Prompt search: unparseable AI response (first 500 chars):", raw.slice(0, 500));
      throw new Error("Could not parse AI response as JSON");
    }

    const rowById = new Map(shortlist.map((c) => [c.id, c]));
    const matches: PromptSearchMatch[] = parsed
      .filter((row) => rowById.has(row.candidate_id))
      .filter((row, i, arr) => arr.findIndex((r) => r.candidate_id === row.candidate_id) === i)
      .map((row) => {
        const c = rowById.get(row.candidate_id)!;
        return {
          candidate_id: row.candidate_id,
          full_name: c.full_name,
          score: typeof row.score === "number" ? row.score : 0,
          reason: row.reason ?? "",
          current_job_title: c.current_job_title,
          current_employer: c.current_employer,
          current_location: c.current_location,
          total_experience_years: c.total_experience_years,
          category: c.category,
          sub_domain: c.sub_domain,
          practices: practicesByCandidateId.get(c.id) ?? [],
          resume_file_url: c.resume_file_url,
        };
      })
      .sort((a, b) => b.score - a.score);

    return { ok: true, matches, scanned: candidates.length };
  } catch (err) {
    console.error("Prompt search failed on every configured AI provider", err);
    const message =
      err instanceof Error
        ? `AI candidate search failed on every configured provider. ${err.message}`
        : "AI candidate search failed. Please try again.";
    return { ok: false, status: 500, error: message };
  }
}
