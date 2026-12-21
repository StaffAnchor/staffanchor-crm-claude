import { NextRequest, NextResponse } from "next/server";
import { createHash } from "crypto";
import { createClient } from "@/lib/supabase/server";
import { generateTextWithFallback } from "@/lib/ai-providers";
import {
  assemblePost, fallbackParts, fieldHighlights, isBarred, linkedinJob, namesClient, publicCompany, publicMandate,
  type ListingMandate, type PostParts,
} from "@/lib/public-listing";

export const runtime = "nodejs";
export const maxDuration = 60;

const JOBS_SITE = process.env.NEXT_PUBLIC_JOBS_SITE_URL ?? "https://jobs.staffanchor.com";

type Row = ListingMandate & { status: string | null; short_code: string | null; is_archived: boolean | null; share_kit?: { post?: string; hash?: string } | null };

// The wording is written once from the role's own text and kept; it is written again only when that text changes.
async function writeParts(m: Row): Promise<{ parts: PostParts; ai: boolean }> {
  const { safe } = publicMandate(m);
  const facts = [
    `Role: ${safe.role_title}`,
    `Company (never name it): ${publicCompany(safe)}`,
    ...fieldHighlights(safe),
    safe.jd_overview && `About: ${safe.jd_overview}`,
    safe.jd_responsibilities && `Responsibilities: ${safe.jd_responsibilities}`,
    safe.jd_candidate_profile && `Candidate: ${safe.jd_candidate_profile}`,
    safe.jd_compensation_benefits && `Benefits: ${safe.jd_compensation_benefits}`,
    !safe.jd_overview && !safe.jd_responsibilities && safe.job_description && `Description: ${safe.job_description}`,
    safe.must_haves?.length && `Must have: ${safe.must_haves.join("; ")}`,
  ].filter(Boolean).join("\n");

  const prompt = `Write the parts of a LinkedIn hiring post. Return only JSON:
{"headline":"We're hiring <role, plural where natural>!","lookingFor":"We're looking for ... (one sentence: who, what they sell, which markets)","highlights":["3 to 5 short points that make this role attractive"],"closing":"If you ..., we'd love to hear from you."}

Rules:
- Use only the facts below. Never add a number, market, benefit or company stage that is not in them.
- Highlights are a few words each, for example "Remote opportunity", "Average deal size: $5,000", "5-day working week", "Growth-stage startup". Use only the ones the facts support.
- Never mention pay or salary. Never name the company, its products or its brands. No links, emojis, hashtags or markdown.
- No wording about age, gender, marital status or religion.

Facts:
${facts}`;

  try {
    const { text } = await generateTextWithFallback(prompt);
    const p = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as PostParts;
    const highlights = (Array.isArray(p.highlights) ? p.highlights : []).map((h) => String(h).replace(/^[\s•\-*]+/, "").trim()).filter(Boolean).slice(0, 5);
    const all = [p.headline, p.lookingFor, p.closing, ...highlights];
    if (all.some((s) => typeof s !== "string" || !s || s.length > 260)) throw new Error("bad shape");
    const known = new Set(facts.replace(/,/g, "").match(/\d+/g) ?? []);
    const joined = all.join(" ");
    if ((joined.replace(/,/g, "").match(/\d+/g) ?? []).some((n) => !known.has(n))) throw new Error("number not in the role");
    if (namesClient(joined, m) || isBarred(joined) || /https?:|www\.|#|\*\*/.test(joined)) throw new Error("not allowed wording");
    return { parts: { headline: p.headline, lookingFor: p.lookingFor, highlights, closing: p.closing }, ai: true };
  } catch {
    return { parts: fallbackParts(safe), ai: false };
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (!me || !["admin", "recruiter", "partner"].includes(me.role)) return NextResponse.json({ error: "Not permitted" }, { status: 403 });

  const body = (await req.json().catch(() => ({}))) as { rewrite?: boolean; post?: string };
  const { data } = await supabase.from("mandates").select("*").eq("id", id).maybeSingle();
  if (!data) return NextResponse.json({ error: "That role could not be found." }, { status: 404 });
  const m = data as Row;

  const live = m.status === "open" && !m.is_archived && !!m.short_code;
  const applyUrl = live ? `${JOBS_SITE}/j/${m.short_code}?utm_source=linkedin&utm_medium=post` : null;
  const hash = createHash("sha256")
    .update(JSON.stringify([m.role_title, publicCompany(m), m.private_terms, m.listing_kind, fieldHighlights(m), m.jd_overview, m.jd_responsibilities, m.jd_candidate_profile, m.jd_compensation_benefits, m.job_description, m.must_haves]))
    .digest("hex");
  const save = async (post: string) => {
    await supabase.from("mandates").update({ share_kit: { post, hash } }).eq("id", id);
  };
  // The link is added on the way out, so a post written while the role was a draft gets it once the role is live.
  const withLink = (post: string) => (applyUrl ? `${post}\n\nApply here: ${applyUrl}` : post);

  let post: string;
  let note: string | null = null;
  if (typeof body.post === "string") {
    // Keeping the recruiter's own edit.
    const edited = body.post.replace(/\n*Apply here:.*$/i, "").trim();
    if (namesClient(edited, m)) return NextResponse.json({ error: "This post names the client. Take the name out first." }, { status: 400 });
    await save(edited);
    post = edited;
  } else if (!body.rewrite && m.share_kit?.post && m.share_kit.hash === hash) {
    post = m.share_kit.post;
  } else {
    const { parts, ai } = await writeParts(m);
    post = assemblePost(parts, publicMandate(m).safe, null);
    // A standard post is not kept, so the next visit tries the full draft again.
    if (ai) await save(post);
    else note = "The AI draft did not pass the checks, so this is a standard post. Try Write again.";
  }

  const jd = linkedinJob(m);
  return NextResponse.json({ ok: true, post: withLink(post), note, applyUrl, jd });
}
