import { Building2, Inbox, CheckCircle2, XCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { loadWaiting, type WaitingItem } from "@/lib/waiting-queue";
import WhatsAppEmployers from "./whatsapp-employers";
import { StatTile } from "@/components/ui/stat-tile";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import EmployerInquiriesView, { type EmployerInquiryRow } from "./employer-inquiries-view";

// Landing page for BOTH leads coming in from staffanchor.com: the Contact
// Us form (name/email/phone/audience/message) and the /employers hiring
// mandate form (company/role/category/city/budget). Neither writes
// straight into a live table anymore -- a mandate submission used to
// insert directly into public.mandates via submit_mandate(), which meant
// any anonymous visitor's junk submission went instantly live as an open
// mandate (and therefore a public job listing on jobs.staffanchor.com)
// with zero review. Both paths now land here for triage; a recruiter
// explicitly promotes a reviewed one into a real Mandate or Client.
export default async function EmployerInquiriesPage() {
  const supabase = await createClient();

  const { data: inquiries } = await supabase
    .from("employer_inquiries")
    .select(
      "id, created_at, company_name, industry, custom_industry, full_name, designation, work_email, mobile_number, audience, message, role_title, category, city, budget_min, budget_max, source, status, notes, converted_client_id, converted_mandate_id, converted_lead_id, sub_domains, cities, experience_min, experience_max, hiring_reason, team_handling, team_size_band, work_mode, working_days, shift_timing, reporting_manager_title, company_size_band, company_highlight_links, sales_cycle, deal_size_currency, deal_size_band, customer_profile, expectation_3_month, expectation_6_month, expectation_1_year, selling_style, preferred_industries, industries_sold_to, languages_required, week_off, week_off_type, rotational_offs_per_week, mandatory_working_days, b2c_customer_types, client_profile, existing_client_id, owner_id, kind, kind_reason"
    )
    .order("created_at", { ascending: false });

  const allRows = (inquiries ?? []) as EmployerInquiryRow[];

  // The "Assign owner" dropdown was previously purely advisory -- any staff
  // member could still view, convert, or bulk-delete any inquiry regardless
  // of who it was assigned to. That's fine for Admin/Recruiter (this intake
  // inbox is a shared triage queue for them, same as the rest of the app),
  // but it broke the Partner-scoping model used everywhere else (Clients,
  // Sales): a Partner should only work inquiries assigned to them, plus
  // still-unclaimed ones they can pick up, not every other rep's leads too.
  const {
    data: { user: viewerUser },
  } = await supabase.auth.getUser();
  const { data: viewerProfile } = viewerUser
    ? await supabase.from("profiles").select("role").eq("id", viewerUser.id).single()
    : { data: null };
  const isPartnerViewer = viewerProfile?.role === "partner";
  const rows = isPartnerViewer
    ? allRows.filter((r) => !r.owner_id || r.owner_id === viewerUser?.id)
    : allRows;

  // Employers who wrote on WhatsApp and are still waiting for a person (not shown to partners).
  let whatsappEmployers: WaitingItem[] = [];
  const svcKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const svcUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!isPartnerViewer && svcKey && svcUrl) {
    const svc = createServiceClient(svcUrl, svcKey, { auth: { persistSession: false } });
    whatsappEmployers = (await loadWaiting(svc).catch(() => [] as WaitingItem[])).filter((w) => w.kind === "employer");
  }

  // For the owner-assignment dropdown -- specialties let the UI suggest a
  // matching B2B/B2C/Non-Sales specialist first for a given inquiry's category.
  const { data: teamMembers } = await supabase
    .from("profiles")
    .select("id, full_name, email, role, specialties")
    .order("full_name", { ascending: true });

  // Headline numbers count genuine employer leads only: jobseeker queries
  // and spam have their own tabs and must not inflate "New".
  const employerRows = rows.filter((r) => r.kind === "employer");
  const counts = {
    total: employerRows.length,
    new: employerRows.filter((r) => r.status === "new").length,
    converted: employerRows.filter((r) => r.status === "converted").length,
    dismissed: employerRows.filter((r) => r.status === "dismissed").length,
  };

  const statTiles = [
    { label: "Employer leads", value: counts.total, icon: Building2, accent: true },
    { label: "New", value: counts.new, icon: Inbox },
    { label: "Converted", value: counts.converted, icon: CheckCircle2 },
    { label: "Dismissed", value: counts.dismissed, icon: XCircle },
  ];

  return (
    <div className="max-w-5xl mx-auto px-6 py-8">
      <div className="flex items-baseline justify-between mb-3">
        <div>
          <h1 className="ros-page-title">Employer Inquiries</h1>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-0.5">
            Genuine hiring enquiries from staffanchor.com and from WhatsApp. Jobseeker queries and spam are filed in their own tabs
          </p>
        </div>
      </div>

      <WhatsAppEmployers items={whatsappEmployers} />

      <div className="bg-slate-50/60 dark:bg-slate-800/50 rounded-ros-lg p-2 mb-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {statTiles.map((t) => {
            const Icon = t.icon;
            return (
              <div key={t.label}>
                <StatTile label={t.label} value={t.value} icon={<Icon className="w-4 h-4" strokeWidth={2} />} accent={t.accent} />
              </div>
            );
          })}
        </div>
      </div>

      {rows.length === 0 ? (
        <Card padded={false}>
          <EmptyState
            icon={<Building2 className="w-6 h-6 text-slate-400" />}
            title="No employer inquiries yet"
            description="Submissions from the staffanchor.com Employers and Contact forms will show up here."
          />
        </Card>
      ) : (
        <EmployerInquiriesView initialRows={rows} teamMembers={teamMembers ?? []} />
      )}
    </div>
  );
}
