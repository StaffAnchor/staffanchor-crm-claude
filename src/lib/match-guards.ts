// Small guards shared by the Matches tab and Smart search. Plain code, no AI call.
import type { SupabaseClient } from "@supabase/supabase-js";

const LEGAL = new Set(["private", "pvt", "limited", "ltd", "llp", "inc", "incorporated", "corp", "corporation", "plc", "company"]);

/** "ECOMMERCE CONSULTANTS PRIVATE LIMITED" and "Ecommerce Consultants Pvt. Ltd." both become "ecommerceconsultants". */
export function normalizeCompany(name: string | null | undefined): string {
  return (name ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !LEGAL.has(w))
    .join("");
}

/** The names a role's client goes by: its registered name, the role's own client name, and any "also known as" names. */
export async function clientNameKeys(
  supabase: SupabaseClient,
  mandate: { client_id?: string | null; client_name?: string | null }
): Promise<string[]> {
  const raw: string[] = [];
  if (mandate.client_name) raw.push(mandate.client_name);
  if (mandate.client_id) {
    const { data } = await supabase.from("clients").select("name, also_known_as").eq("id", mandate.client_id).maybeSingle();
    if (data?.name) raw.push(data.name as string);
    if (data?.also_known_as) raw.push(...String(data.also_known_as).split(/[,;|\n]+/));
  }
  return Array.from(new Set(raw.map(normalizeCompany).filter((k) => k.length >= 4)));
}

/** True when someone's current employer is the role's client (or one of its other names). Anyone there is the client's own staff. */
export function worksAtClient(employer: string | null | undefined, keys: string[]): boolean {
  const e = normalizeCompany(employer);
  if (e.length < 4 || keys.length === 0) return false;
  return keys.some((k) => e === k || (k.length >= 6 && e.startsWith(k)) || (e.length >= 6 && k.startsWith(e)));
}

/**
 * Pay that cannot be right for the experience: under 3 LPA with five or more years almost always means a typo, a monthly
 * figure or a part-time role. It is not used to include or exclude anyone; it says "confirm on a call".
 */
export function implausiblePay(pay: unknown, years: unknown): string | null {
  const p = typeof pay === "number" ? pay : Number(pay);
  const y = typeof years === "number" ? years : Number(years);
  if (!Number.isFinite(p) || !Number.isFinite(y) || p <= 0) return null;
  if (y >= 5 && p < 3) return `Pay on file (${p} LPA) looks too low for ${Math.round(y)} years. Confirm it on a call.`;
  return null;
}
