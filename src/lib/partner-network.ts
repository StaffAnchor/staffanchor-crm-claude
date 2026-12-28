// Shared by the admin controls and the partner portal for roles opened to recruitment partners.

export const COMMISSION_OPTIONS = [3, 3.5, 4, 4.16, 4.5, 5, 5.5, 6] as const;
export const GUARANTEE_OPTIONS = [30, 45, 60, 90, 120, 180] as const;
export const DEFAULT_COMMISSION = 4.16;
export const DEFAULT_GUARANTEE = 90;

export type Visibility = "internal" | "selected" | "all";
export const VISIBILITY_LABEL: Record<Visibility, string> = {
  internal: "Internal only",
  selected: "Selected partners",
  all: "Everyone: public partner page and all approved partners",
};

export type PartnerApplicationRow = {
  id: string;
  mandate_id: string;
  role_title: string;
  partner_id: string;
  partner_name: string | null;
  partner_email: string | null;
  agency_name: string | null;
  pitch: string;
  profile_url: string | null;
  can_bring: string | null;
  status: "applied" | "approved" | "rejected" | "withdrawn";
  created_at: string;
  decision_note: string | null;
  total_experience_years: number | null;
  b2b_sales_hiring_experience_years: number | null;
  roles_hired_for: string[] | null;
  industries_hired_for: string[] | null;
  linkedin_connections_band: string | null;
  current_location: string | null;
  linkedin_url: string | null;
  expected_hours_per_week: string | null;
};

const inr = new Intl.NumberFormat("en-IN");
export const formatRupees = (n: number) => `₹${inr.format(Math.round(n))}`;

/** Commission on a hire at `lpa` lakhs a year: annual CTC x the role's percentage. */
export const commissionFor = (lpa: number, pct: number) => Math.round((lpa * 100000 * pct) / 100);

export const percentText = (pct: number) => `${Number(pct)}%`;

export const payRange = (min: number | null, max: number | null) => {
  if (!min && !max) return null;
  const lo = min ?? max;
  const hi = max ?? min;
  return lo === hi ? `₹${lo} LPA` : `₹${lo} to ${hi} LPA`;
};
