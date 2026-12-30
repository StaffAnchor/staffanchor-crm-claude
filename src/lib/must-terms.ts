// Turns a plain requirement ("worked in the education sector", "channel sales") into the words a CV would use for it,
// so a search can find people by what their CV says, not only by how close the whole profile is in meaning.
// Plain code, no AI call: the same text always gives the same words.

const GROUPS: string[][] = [
  ["education", "educational", "edtech", "ed-tech", "e-learning", "elearning", "university", "universities", "school", "schools", "academic", "academy", "upskilling", "institute"],
  // "partner" alone is not channel work (a law-firm partner, a business partner): only the channel and partner-selling phrases count.
  ["channel", "channel partner", "partner manage", "partner sales", "partner program", "partner ecosystem", "partner network", "partnerships", "reseller", "distributor", "alliance", "dealer", "franchise"],
  ["saas", "software-as-a-service"],
  ["bfsi", "banking", "bank", "insurance", "nbfc", "fintech", "financial"],
  ["cybersecurity", "cyber", "infosec", "security"],
  ["telecom", "telecommunications", "telco"],
  ["healthcare", "pharma", "pharmaceutical", "hospital", "medical", "lifesciences"],
  ["government", "psu", "public-sector", "institutional", "defence", "defense"],
  ["enterprise", "corporate", "key-account", "strategic-accounts"],
  ["ecommerce", "e-commerce", "marketplace", "retail"],
  ["manufacturing", "industrial", "engineering"],
];

// Words that say nothing about WHAT the person did, so they never count as a hit.
const SKIP = new Set([
  "the", "and", "for", "with", "who", "has", "have", "had", "having", "must", "should", "need", "needs", "needed", "preferred", "mandatory", "required",
  "experience", "experienced", "worked", "working", "work", "sector", "sectors", "field", "fields", "industry", "industries", "background", "domain", "space",
  "years", "year", "yrs", "candidate", "candidates", "person", "people", "role", "roles", "strong", "good", "excellent", "ideally", "knowledge", "skills", "skill",
  "not", "but", "also", "nor", "very", "well", "from", "into", "out", "can", "will", "are", "was", "were", "get", "able", "sales", "selling", "business", "management", "manager", "managing", "team", "teams", "based", "relocate", "willing", "open", "than", "more", "least", "any", "all",
]);

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9+#-]+/).map((t) => t.replace(/^-+|-+$/g, "")).filter((t) => t.length > 2);

/** The words that would show a CV meets this requirement. Empty when the requirement has nothing checkable (e.g. "hunter, not farmer"). */
export function termsFor(requirement: string): string[] {
  const out = new Set<string>();
  for (const w of words(requirement)) {
    if (SKIP.has(w)) continue;
    const group = GROUPS.find((g) => g.some((t) => t === w || (w.length > 4 && t.startsWith(w)) || (t.length > 4 && w.startsWith(t))));
    if (group) group.forEach((t) => out.add(t));
    else out.add(w);
  }
  return Array.from(out).slice(0, 24);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** True when any of the words starts a word in the text ("partner" finds "partners" and "partnership"). */
export function textHasAny(textLower: string, terms: string[]): boolean {
  if (terms.length === 0) return false;
  return new RegExp(`(^|[^a-z0-9])(?:${terms.map(escape).join("|")})`, "i").test(textLower);
}

/** "Telecom, Financial Services, IT, Consulting or EdTech": any one of the listed items is enough. */
export function anyOfItems(clause: string): string[] | null {
  // Place and years clauses are not lists of sectors: "based in Noida, Mumbai or Pune" is about where someone lives now.
  if (/\b(based|located|relocat|willing|location|city|cities|remote|years?|yrs)\b/i.test(clause)) return null;
  const body = clause.replace(/^[^:]*:/, "").replace(/\b(experience|background|exposure|worked)\s+(in|with|of)\b/i, "");
  const parts = body.split(/,|\bor\b|\//i).map((p) => p.trim()).filter((p) => p.length > 1);
  return parts.length >= 3 ? parts : null;
}

/** One group of acceptable words per meaningful word in the requirement: "worked in education or edtech" gives one group, the education words. */
export function termGroups(requirement: string): string[][] {
  const groups: string[][] = [];
  for (const w of words(requirement)) {
    if (SKIP.has(w)) continue;
    const g = termsFor(w);
    const key = g.slice().sort().join("|");
    if (!groups.some((x) => x.slice().sort().join("|") === key)) groups.push(g);
  }
  return groups;
}
