// Everything a candidate or the public reads about a role (LinkedIn post, LinkedIn job, JD PDF, JD email) is built
// through these rules: the client is never named, and no contact details or discriminatory wording go out.

export type ListingMandate = {
  role_title: string;
  client_name: string | null;
  public_client_label: string | null;
  private_terms?: string[] | null;
  city: string | null;
  cities: string[] | null;
  budget_min: number | null;
  budget_max: number | null;
  show_pay_on_listing?: boolean | null;
  experience_min: number | null;
  experience_max: number | null;
  work_mode: string | null;
  working_days?: string | null;
  deal_size_band?: string | null;
  deal_size_currency?: string | null;
  sales_cycle?: string | null;
  job_description?: string | null;
  jd_overview: string | null;
  jd_responsibilities: string | null;
  jd_candidate_profile: string | null;
  jd_compensation_benefits: string | null;
  must_haves: string[] | null;
  good_to_haves: string[] | null;
  listing_kind?: string | null;
};

const HIDDEN_LABEL = "A confidential client";
const SUFFIXES = /[\s,]+(\(i\)|\(india\)|india|pvt\.?|private|ltd\.?|limited|llp|llc|inc\.?|technologies|technology|solutions)\.?$/i;

/** The ways the client's name could appear in text. */
export function clientTerms(m: Pick<ListingMandate, "client_name" | "private_terms">): string[] {
  const out = new Set<string>();
  let name = (m.client_name ?? "").trim();
  if (name && !/staffanchor/i.test(name)) {
    out.add(name);
    name = name.replace(/\((i|india)\)/gi, " ").replace(/\s+/g, " ").trim();
    out.add(name);
    while (SUFFIXES.test(name)) {
      name = name.replace(SUFFIXES, "").trim();
      out.add(name);
    }
    out.add(name.replace(/\.(com|in|io|ai|co)$/i, ""));
  }
  for (const t of m.private_terms ?? []) out.add(t.trim());
  // Longest first, so a full name is replaced before its shorter form.
  return [...out].filter((t) => t.length >= 3).sort((a, b) => b.length - a.length);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const termRe = (t: string) => new RegExp(`(?<![A-Za-z0-9])${escapeRe(t)}(?![A-Za-z0-9])`, "gi");

export const namesClient = (text: string, m: Pick<ListingMandate, "client_name" | "private_terms">) => clientTerms(m).some((t) => termRe(t).test(text));

/** The line shown instead of the client's name. */
export function publicCompany(m: Pick<ListingMandate, "client_name" | "public_client_label" | "private_terms">): string {
  const label = m.public_client_label?.trim();
  return label && !namesClient(label, m) ? label : HIDDEN_LABEL;
}

/** Removes the client's name, links, emails and phone numbers from a piece of JD text. */
export function scrub(text: string, m: Pick<ListingMandate, "client_name" | "private_terms">): string {
  // A sentence that carries a link, email or phone number is dropped whole, so nothing is left half-said.
  let out = text
    .replace(/\b[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "\u0001")
    .replace(/\b(?:https?:\/\/|www\.)\S*[^\s.,;)]/gi, "\u0001")
    .replace(/(?<!\d)(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g, "\u0001")
    .replace(/[^.!?\n]*\u0001[^.!?\n]*[.!?]?/g, "");
  for (const t of clientTerms(m)) out = out.replace(termRe(t), "the company");
  return out.replace(/[ \t]{2,}/g, " ").replace(/(^|[.!?]\s+)the company/g, (_, p) => `${p}The company`);
}

// Wording a job post may not carry: age, gender, marital status, religion, caste, looks.
const BARRED = /\b(male|female|males|females|gentlemen|ladies|married|unmarried|religion|caste|hindus?|muslims?|christians?|good[- ]looking|pleasing personality|age limit|years of age|years old|aged \d+|young (candidates?|professionals?|persons?|dynamic))\b/i;

export const isBarred = (line: string) => BARRED.test(line);

const bullets = (v: string | null | undefined) => (v ?? "").split("\n").map((l) => l.replace(/^[\s•\-*]+/, "").trim()).filter(Boolean);

/** A copy of the role that is safe to publish, plus the lines that were left out and why they were. */
export function publicMandate<T extends ListingMandate>(m: T): { safe: T; removed: string[] } {
  const removed: string[] = [];
  const keep = (lines: string[]) => lines.filter((l) => (isBarred(l) ? (removed.push(l), false) : true)).map((l) => scrub(l, m));
  const block = (v: string | null | undefined) => (v ? keep(v.split("\n")).join("\n") : null);
  const hidePay = m.show_pay_on_listing === false;
  return {
    safe: {
      ...m,
      role_title: cleanTitle(scrub(m.role_title, m)),
      job_description: block(m.job_description),
      jd_overview: block(m.jd_overview),
      jd_responsibilities: block(m.jd_responsibilities),
      jd_candidate_profile: block(m.jd_candidate_profile),
      jd_compensation_benefits: block(m.jd_compensation_benefits),
      must_haves: keep(m.must_haves ?? []),
      good_to_haves: keep(m.good_to_haves ?? []),
      budget_min: hidePay ? null : m.budget_min,
      budget_max: hidePay ? null : m.budget_max,
    },
    removed,
  };
}

/** A job title only: no pay, no "urgent" or "hiring", no emojis or exclamation marks. */
export function cleanTitle(title: string): string {
  return title
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\b(urgent(ly)?( hiring)?|we('| a)re hiring|hiring|immediate joiners?)\b\s*[:!|–-]?/gi, "")
    .replace(/(₹|\brs\.?|\binr)\s*\d[\d.\s–-]*(lpa\b|lakhs?\b|l\b)?|\b\d[\d.\s–-]*(lpa|lakhs?)\b/gi, "")
    .replace(/\(\s*\)/g, "")
    .replace(/!+/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s|:–-]+|[\s|:–-]+$/g, "")
    .trim();
}

export function experienceText(min: number | null, max: number | null): string | null {
  // A maximum below the minimum is a typing mistake, so only the minimum is used.
  const hi = max != null && min != null && max < min ? null : max;
  if (min != null && hi != null) return min === hi ? `${min} years` : `${min}-${hi} years`;
  if (min != null) return `${min}+ years`;
  return hi != null ? `Up to ${hi} years` : null;
}

export const listingCities = (m: ListingMandate) => (m.cities?.length ? m.cities : m.city ? [m.city] : []);
export const isRemote = (m: ListingMandate) => /remote/i.test(m.work_mode ?? "") || listingCities(m).some((c) => /remote/i.test(c));

/** Highlights that come straight from the role's own fields. */
export function fieldHighlights(m: ListingMandate): string[] {
  const cities = listingCities(m).filter((c) => !/remote/i.test(c));
  const exp = experienceText(m.experience_min, m.experience_max);
  return [
    isRemote(m) ? "Remote opportunity" : cities.length ? `Location: ${cities.join(", ")}` : null,
    !isRemote(m) && m.work_mode ? `Work mode: ${m.work_mode}` : null,
    exp ? `Experience: ${exp}` : null,
    m.deal_size_band ? `Deal size: ${m.deal_size_currency ? `${m.deal_size_currency} ` : ""}${m.deal_size_band}` : null,
    m.working_days ? `${m.working_days.replace(/\s*days?$/i, "")}-day working week` : null,
  ].filter(Boolean) as string[];
}

export type PostParts = { headline: string; lookingFor: string; highlights: string[]; closing: string };

export function fallbackParts(m: ListingMandate): PostParts {
  const exp = experienceText(m.experience_min, m.experience_max);
  return {
    headline: `We're hiring: ${m.role_title}!`,
    lookingFor: `We're looking for professionals ${exp ? `with ${exp} of experience ` : ""}to join ${publicCompany(m).replace(/^A /, "a ")}.`,
    highlights: fieldHighlights(m),
    closing: "If this sounds like you, we'd love to hear from you.",
  };
}

/** The feed post, always in the same order, with the apply link last. */
export function assemblePost(p: PostParts, m: ListingMandate, applyUrl: string | null): string {
  const pipeline = m.listing_kind === "pipeline";
  return [
    [pipeline ? `Building our talent pipeline: ${m.role_title}` : p.headline, p.lookingFor].join("\n"),
    p.highlights.length ? ["Role highlights:", ...p.highlights.map((h) => `• ${h}`)].join("\n") : "",
    [p.closing, pipeline ? "This is a pipeline role: we will reach out when a company hiring in this space has an opening that fits." : ""].filter(Boolean).join("\n"),
    applyUrl ? `Apply here: ${applyUrl}` : "",
  ].filter(Boolean).join("\n\n");
}

type Block = { heading: string; paragraphs?: string[]; bullets?: string[] };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The job description for a LinkedIn job listing. The title and location go in LinkedIn's own fields. */
export function linkedinJob(raw: ListingMandate): { title: string; location: string; workplace: string | null; html: string; text: string; removed: string[] } {
  const { safe: m, removed } = publicMandate(raw);
  const company = publicCompany(m);
  const cities = listingCities(m).filter((c) => !/remote/i.test(c));
  const exp = experienceText(m.experience_min, m.experience_max);
  const pay = m.budget_min || m.budget_max
    ? m.budget_min && m.budget_max && m.budget_min !== m.budget_max ? `INR ${m.budget_min}-${m.budget_max} lakh a year` : `INR ${m.budget_min ?? m.budget_max} lakh a year`
    : null;
  const structured = m.jd_overview || m.jd_responsibilities || m.jd_candidate_profile;

  const blocks: Block[] = [
    {
      heading: "Company description",
      paragraphs: [
        m.listing_kind === "pipeline"
          ? "StaffAnchor is a recruitment firm for sales and revenue roles. This is a talent pipeline posting for companies hiring in this space, not a single open position."
          : `StaffAnchor is a recruitment firm for sales and revenue roles, hiring on behalf of ${company.replace(/^A /, "a ")}.`,
      ],
    },
    {
      heading: "Role description",
      paragraphs: [m.jd_overview?.trim() || (!structured ? m.job_description?.trim() : "") || ""].filter(Boolean),
      bullets: bullets(m.jd_responsibilities),
    },
    {
      heading: "Qualifications",
      bullets: [...(exp ? [`Experience: ${exp}`] : []), ...bullets(m.jd_candidate_profile), ...(m.must_haves ?? [])],
    },
    { heading: "Good to have", bullets: m.good_to_haves ?? [] },
    { heading: "Compensation and benefits", bullets: [...(pay ? [pay] : []), ...bullets(m.jd_compensation_benefits)] },
  ].filter((b) => b.paragraphs?.length || b.bullets?.length);

  return {
    title: m.role_title,
    location: cities.join(", ") || (isRemote(m) ? "India" : ""),
    workplace: isRemote(m) ? "Remote" : m.work_mode,
    text: blocks.map((b) => [b.heading.toUpperCase(), ...(b.paragraphs ?? []), ...(b.bullets ?? []).map((x) => `• ${x}`)].join("\n")).join("\n\n"),
    html: blocks
      .map((b) => `<p><b>${esc(b.heading)}</b></p>${(b.paragraphs ?? []).map((p) => `<p>${esc(p)}</p>`).join("")}${b.bullets?.length ? `<ul>${b.bullets.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}`)
      .join(""),
    removed,
  };
}
