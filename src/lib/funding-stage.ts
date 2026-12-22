// Funding stage of the company a person works at now or worked at last. Stored in company_stages; unknown = no row.
export const FUNDED_STAGES = ["seed", "series_a", "series_b_plus"] as const;
export const STAGE_LABEL: Record<string, string> = {
  funded: "Any funded startup",
  seed: "Seed",
  series_a: "Series A",
  series_b_plus: "Series B+",
  bootstrapped: "Bootstrapped",
  established: "Established or listed",
};
// Filter values the People page accepts; "funded" means any of the three funded stages.
export const FUNDING_FILTER_OPTIONS = ["funded", "seed", "series_a", "series_b_plus"];

export function fundingFilterStages(raw: string | undefined): string[] {
  const vals = (raw ?? "").split(",").filter(Boolean);
  const out = new Set<string>();
  for (const v of vals) {
    if (v === "funded") FUNDED_STAGES.forEach((s) => out.add(s));
    else if ((FUNDED_STAGES as readonly string[]).includes(v)) out.add(v);
  }
  return [...out];
}
