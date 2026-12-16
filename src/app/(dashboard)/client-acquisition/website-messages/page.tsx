import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";
import MessagesView, { type WebsiteMessage } from "./messages-view";

export const dynamic = "force-dynamic";

const last10 = (s: string) => s.replace(/\D/g, "").slice(-10);

type Found = { id: string; phone: string | null; alt_phones: string[] | null; email: string | null; resume_file_url: string | null };

// Matches each job seeker's mobile number or email to a candidate profile. If a lookup fails, those
// rows stay unmarked rather than being shown as "Not registered".
async function withProfiles(admin: SupabaseClient, rows: WebsiteMessage[]) {
  const wanted = rows.filter((r) => r.kind === "contact" && r.contact && (r.intent === "jobseeker" || r.intent === "status"));
  const phones = new Set<string>();
  const emails = new Set<string>();
  for (const r of wanted) {
    const c = r.contact!.trim();
    if (c.includes("@")) {
      const e = c.toLowerCase();
      if (/^[a-z0-9._%+-]+@[a-z0-9.-]+$/.test(e)) emails.add(e);
    } else if (last10(c).length === 10) phones.add(last10(c));
  }
  const terms = [
    ...Array.from(phones).flatMap((p) => [`phone.ilike.%${p}%`, `alt_phones.cs.{${p}}`]),
    // "_" is a wildcard in ilike, so the match is checked again below.
    ...Array.from(emails).map((e) => `email.ilike.${e}`),
  ];
  const found: Found[] = [];
  for (let i = 0; i < terms.length; i += 40) {
    const { data, error } = await admin
      .from("candidates")
      .select("id, phone, alt_phones, email, resume_file_url")
      .or(terms.slice(i, i + 40).join(","))
      .limit(1000);
    if (error) return rows;
    found.push(...((data ?? []) as Found[]));
  }
  const checked = new Set(wanted.map((r) => r.id));
  return rows.map((r) => {
    if (!checked.has(r.id)) return r;
    const c = r.contact!.trim();
    const isMail = c.includes("@");
    const p = last10(c);
    if (isMail ? !emails.has(c.toLowerCase()) : p.length !== 10) return r;
    const hits = found.filter((f) =>
      isMail ? f.email?.toLowerCase() === c.toLowerCase() : (f.phone ?? "").replace(/\D/g, "").includes(p) || (f.alt_phones ?? []).includes(p)
    );
    const hit = hits.find((f) => f.resume_file_url) ?? hits[0];
    return { ...r, profile: hit ? { id: hit.id, hasCv: !!hit.resume_file_url } : null };
  });
}

// Messages typed into the website message box where the visitor then did something: left an email or
// mobile number, or tapped the main next step. Everything else typed there is only used to improve the
// routing and is not shown here. Read with the service key because the table has no staff policies.
export default async function WebsiteMessagesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (!me || !["admin", "recruiter", "partner"].includes(me.role)) redirect("/candidates");

  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  let rows: WebsiteMessage[] = [];
  if (key && url) {
    const admin = createSupabaseClient(url, key, { auth: { persistSession: false } });
    const since = new Date(new Date().getTime() - 60 * 86_400_000).toISOString();
    const { data } = await admin
      .from("public_assist_events")
      .select("id, created_at, site, kind, message, intent, entities, contact, handled_at")
      .in("kind", ["contact", "confirmed"])
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(300);
    rows = (data ?? []) as WebsiteMessage[];
    // Whether a person is in the candidate database is for the core team only, not partners.
    if (me.role !== "partner") rows = await withProfiles(admin, rows);
  }
  return <MessagesView rows={rows} />;
}
