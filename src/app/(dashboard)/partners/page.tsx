import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import VendorApplicationsPanel from "../vendors/vendor-applications-panel";
import InviteAgencyForm from "../vendors/invite-agency-form";
import AssignAgencyControl from "../vendors/assign-agency-control";
import EditCommissionControl from "../vendors/edit-commission-control";
import PartnerApplicationsList from "../mandates/[id]/partner-applications-list";
import PartnerAccessButton from "../mandates/[id]/partner-access-button";
import { SubmissionsToCheck, SubmissionRecord, type SubmissionRow } from "./submissions-review";
import InterestsList, { type InterestRow } from "./interests-list";
import ClientNamesBoard, { type NdaOverviewRow, type RevealRow, type SignedRow } from "./client-names-board";
import CommissionsBoard, { type CommissionRow } from "./commissions-board";
import OnboardingBoard, { type OverviewRow, type PayoutRow } from "./onboarding-board";
import { VISIBILITY_LABEL, type PartnerApplicationRow, type Visibility } from "@/lib/partner-network";

type View = "review" | "roles" | "onboarding" | "commissions" | "clients" | "partners" | "candidates";
const VIEWS: { key: View; label: string }[] = [
  { key: "review", label: "To review" },
  { key: "roles", label: "Roles" },
  { key: "onboarding", label: "Onboarding" },
  { key: "commissions", label: "Commissions" },
  { key: "clients", label: "Client names" },
  { key: "partners", label: "Partners" },
  { key: "candidates", label: "Candidates" },
];

type CandidateRow = { candidate_id: string; candidate_name: string; job_title: string | null; employer: string | null; partner_name: string; agency_name: string | null; mandate_id: string; role_title: string; stage: string; submitted_at: string };

const when = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const tone: Record<string, string> = { invited: "bg-amber-50 text-amber-700", active: "bg-emerald-50 text-emerald-700", paused: "bg-slate-100 text-slate-500" };

// Everything about recruitment partners in one place: who wants in, getting them started (agreement), who is active, and what they sent.
export default async function PartnersPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const sp = await searchParams;
  const view: View = (VIEWS.find((v) => v.key === sp.view)?.key ?? "review");

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (me?.role !== "admin") redirect("/candidates");

  const [{ data: overviewData }, { data: toCheckData }, { data: pendingApps }, { data: roleApps }, { data: interestData }, { data: payoutData }, { data: commissionData }, { data: activityData }] = await Promise.all([
    supabase.rpc("admin_partner_overview"),
    supabase.rpc("admin_list_partner_submissions", { p_outcome: "needs_review", p_limit: 100 }),
    supabase
      .from("vendor_applications")
      .select("id, full_name, email, phone, linkedin_url, current_location, total_experience_years, b2b_sales_hiring_experience_years, enterprise_sales_hiring_experience_years, roles_hired_for, industries_hired_for, linkedin_connections_band, has_linkedin_recruiter_or_navigator, has_job_portal_access, interested_in_paid_job_portal_access, expected_hours_per_week, languages_known, available_to_start, additional_notes, resume_file_path, created_at")
      .eq("status", "applied")
      .order("created_at", { ascending: false }),
    supabase.rpc("admin_list_partner_applications", { p_mandate_id: null, p_status: "applied" }),
    supabase
      .from("partner_role_interests")
      .select("id, pitch, created_at, mandate_id, mandates(role_title), vendor_applications(full_name, email, linkedin_url, status)")
      .eq("status", "interested")
      .order("created_at", { ascending: false }),
    supabase.rpc("admin_payout_overview"),
    supabase.rpc("admin_partner_commissions"),
    supabase.rpc("admin_partner_role_activity"),
  ]);
  const payout: Record<string, PayoutRow> = {};
  for (const p of (payoutData ?? []) as PayoutRow[]) payout[p.agency_id] = p;
  const payoutToReview = Object.values(payout).filter((p) => p.status === "submitted" || p.change_pending).length;
  const interests: InterestRow[] = ((interestData ?? []) as unknown as { id: string; pitch: string; created_at: string; mandate_id: string; mandates: { role_title: string } | null; vendor_applications: { full_name: string; email: string; linkedin_url: string | null; status: string } | null }[]).map((i) => ({
    id: i.id, pitch: i.pitch, created_at: i.created_at, mandate_id: i.mandate_id, role_title: i.mandates?.role_title ?? "a role",
    full_name: i.vendor_applications?.full_name ?? "Someone", email: i.vendor_applications?.email ?? "", linkedin_url: i.vendor_applications?.linkedin_url ?? null,
    partner_status: i.vendor_applications?.status ?? "applied",
  }));
  const overview = (overviewData ?? []) as (OverviewRow & { pending_role_applications: number; active_roles: number; candidates_submitted: number; last_submission_at: string | null })[];
  const roleApplications = (roleApps ?? []) as PartnerApplicationRow[];
  const toCheck = (toCheckData ?? []) as SubmissionRow[];

  const toReview = (pendingApps ?? []).length + roleApplications.length + interests.length + toCheck.length;
  const needAgreement = overview.filter((o) => o.agreement_status !== "accepted").length + payoutToReview;
  const commissions = (commissionData ?? []) as CommissionRow[];
  const commissionsNeedYou = commissions.filter((c) => c.status === "awaiting_approval" || c.status === "on_hold").length;
  type Activity = { mandate_id: string; partner_name: string; sent: number; with_client: number; interviewing: number; placed: number; waiting_review: number };
  const activity = new Map<string, Activity[]>();
  for (const a of (activityData ?? []) as Activity[]) activity.set(a.mandate_id, [...(activity.get(a.mandate_id) ?? []), a]);
  const counts: Partial<Record<View, number>> = { review: toReview, onboarding: needAgreement, commissions: commissionsNeedYou };

  let body: React.ReactNode = null;

  if (view === "review") {
    const applications = await Promise.all(
      (pendingApps ?? []).map(async (a) => {
        let resumeSignedUrl: string | null = null;
        if (a.resume_file_path) {
          const { data: signed } = await supabase.storage.from("resumes").createSignedUrl(a.resume_file_path, 60 * 60 * 12);
          resumeSignedUrl = signed?.signedUrl ?? null;
        }
        const rest = { ...a } as Omit<typeof a, "resume_file_path"> & { resume_file_path?: string | null };
        delete rest.resume_file_path;
        return { ...rest, resumeSignedUrl };
      })
    );
    body = (
      <div className="space-y-8">
        <section>
          <h2 className="mb-1 text-[15px] font-semibold text-slate-900 dark:text-slate-100">Candidates to check ({toCheck.length})</h2>
          <p className="mb-2 text-[13px] text-slate-500">A partner sent someone we already know, or someone another partner sent for a different role. Nothing is added and nobody is told who owns them until you decide.</p>
          <SubmissionsToCheck rows={toCheck} />
        </section>
        <section>
          <h2 className="mb-1 text-[15px] font-semibold text-slate-900 dark:text-slate-100">Want to join ({applications.length})</h2>
          <p className="mb-2 text-[13px] text-slate-500">Applied at vendors.staffanchor.com. Approving emails them a sign-up link. Then send their agreement under Onboarding.</p>
          <VendorApplicationsPanel applications={applications} />
        </section>
        <section>
          <h2 className="mb-1 text-[15px] font-semibold text-slate-900 dark:text-slate-100">Asked for a role on the public page ({interests.length})</h2>
          <p className="mb-2 text-[13px] text-slate-500">From vendors.staffanchor.com, with a note on why they fit. Approve them as a partner first, then for the role.</p>
          <InterestsList rows={interests} />
        </section>
        <section>
          <h2 className="mb-1 text-[15px] font-semibold text-slate-900 dark:text-slate-100">Applied for a role ({roleApplications.length})</h2>
          <p className="mb-2 text-[13px] text-slate-500">Partners asking to work on a role you opened to them. Approving gives them that role.</p>
          <PartnerApplicationsList rows={roleApplications} showRole empty="No partner has applied for a role." />
        </section>
      </div>
    );
  } else if (view === "roles") {
    const [{ data: mandateData }, { data: assignData }, { data: waitData }] = await Promise.all([
      supabase
        .from("mandates")
        .select("id, role_title, client_name, status, partner_visibility, partner_commission_pct, partner_guarantee_days, partner_apply_deadline, partner_max_submissions")
        .in("status", ["open", "draft", "on_hold"])
        .order("created_at", { ascending: false })
        .limit(300),
      supabase.from("mandate_assignments").select("mandate_id"),
      supabase.from("partner_role_applications").select("mandate_id").eq("status", "applied"),
    ]);
    type M = { id: string; role_title: string; client_name: string | null; status: string; partner_visibility: Visibility; partner_commission_pct: number | null; partner_guarantee_days: number | null; partner_apply_deadline: string | null; partner_max_submissions: number | null };
    const mandates = (mandateData ?? []) as M[];
    const working = new Map<string, number>();
    for (const a of (assignData ?? []) as { mandate_id: string }[]) working.set(a.mandate_id, (working.get(a.mandate_id) ?? 0) + 1);
    const waiting = new Map<string, number>();
    for (const a of (waitData ?? []) as { mandate_id: string }[]) waiting.set(a.mandate_id, (waiting.get(a.mandate_id) ?? 0) + 1);
    for (const i of interests) waiting.set(i.mandate_id, (waiting.get(i.mandate_id) ?? 0) + 1);
    const openRoles = mandates.filter((m) => m.partner_visibility !== "internal");
    const internalRoles = mandates.filter((m) => m.partner_visibility === "internal" && m.status === "open");
    const row = (m: M) => (
      <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
        <td className="px-3 py-2.5">
          <Link href={`/mandates/${m.id}`} className="font-medium text-slate-900 hover:underline dark:text-slate-100">{m.role_title}</Link>
          <p className="text-[13px] text-slate-500">{m.client_name ?? ""}</p>
        </td>
        <td className="px-3 py-2.5 text-[13px] text-slate-600 dark:text-slate-400">
          {m.partner_visibility === "internal" ? "Internal only" : (
            <>
              <span className="font-medium text-slate-900 dark:text-slate-100">{m.partner_commission_pct != null ? `${Number(m.partner_commission_pct).toFixed(2)}%` : "-"}</span> of CTC, {m.partner_guarantee_days ?? "-"}-day guarantee
              {m.partner_apply_deadline ? <span className="block text-slate-400">Open until {when(m.partner_apply_deadline)}</span> : null}
              {m.partner_max_submissions ? <span className="block text-slate-400">Up to {m.partner_max_submissions} candidates</span> : null}
            </>
          )}
        </td>
        <td className="px-3 py-2.5 text-[13px]">
          {m.partner_visibility === "internal" ? <span className="text-slate-400">Not shown</span>
            : m.status !== "open" ? <span className="text-amber-700">Not shown: role is {m.status}</span>
            : m.partner_visibility === "all" ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">On the public page</span>
            : <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-700">Invited partners only</span>}
        </td>
        <td className="px-3 py-2.5 tabular-nums text-[13px] text-slate-600 dark:text-slate-400">
          {working.get(m.id) ?? 0} working{(waiting.get(m.id) ?? 0) > 0 && <span className="ml-1 text-amber-700">+{waiting.get(m.id)} asked</span>}
          {(activity.get(m.id) ?? []).filter((a) => a.sent > 0).map((a) => (
            <span key={a.partner_name} className="mt-0.5 block text-xs text-slate-500">{a.partner_name}: {a.sent} sent, {a.with_client} with client{a.placed > 0 ? `, ${a.placed} placed` : ""}{a.waiting_review > 0 ? `, ${a.waiting_review} to check` : ""}</span>
          ))}
        </td>
        <td className="px-3 py-2.5 text-right"><PartnerAccessButton mandateId={m.id} label={m.partner_visibility === "internal" ? "Open for partners" : "Edit terms"} /></td>
      </tr>
    );
    const head = (
      <thead className="border-b border-slate-200 bg-slate-50/70 text-[12px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
        <tr>
          <th className="px-3 py-2 text-left">Role</th>
          <th className="px-3 py-2 text-left">Partner terms</th>
          <th className="px-3 py-2 text-left">Where partners see it</th>
          <th className="px-3 py-2 text-left">Partners</th>
          <th className="px-3 py-2" />
        </tr>
      </thead>
    );
    body = (
      <div className="space-y-8">
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-[13px] text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
          <p><span className="font-medium text-slate-900 dark:text-slate-100">How it shows on the public page.</span> A role set to <span className="font-medium">&ldquo;{VISIBILITY_LABEL.all}&rdquo;</span> and open appears at <a href="https://vendors.staffanchor.com" target="_blank" rel="noreferrer" className="text-teal-700 underline">vendors.staffanchor.com</a> with the title, location, experience and a description that never names the client. The commission, guarantee and example payout show only after a visitor verifies their email and uploads a CV.</p>
          <p className="mt-1">&ldquo;Selected partners&rdquo; roles never appear on the public page. Only the partners you pick can see them in their portal. The commission and guarantee lock once the first partner asks for the role.</p>
        </div>
        <section>
          <h2 className="mb-2 text-[15px] font-semibold text-slate-900 dark:text-slate-100">Open to partners ({openRoles.length})</h2>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
            <table className="w-full text-[14px] tabular-nums">{head}<tbody className="divide-y divide-slate-100 dark:divide-slate-800">{openRoles.map(row)}{openRoles.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-400">No role is open to partners yet. Pick one below.</td></tr>}</tbody></table>
          </div>
        </section>
        <section>
          <h2 className="mb-2 text-[15px] font-semibold text-slate-900 dark:text-slate-100">Open roles kept internal ({internalRoles.length})</h2>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
            <table className="w-full text-[14px] tabular-nums">{head}<tbody className="divide-y divide-slate-100 dark:divide-slate-800">{internalRoles.map(row)}{internalRoles.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-400">Every open role is already open to partners.</td></tr>}</tbody></table>
          </div>
        </section>
      </div>
    );
  } else if (view === "onboarding") {
    body = (
      <div>
        <p className="mb-3 text-[13px] text-slate-500">Each partner and what is left before they can work: sign-up, the agreement, and their payout details. Send the agreement from here; they accept it and add their bank details in their portal.</p>
        <OnboardingBoard rows={overview} payout={payout} />
      </div>
    );
  } else if (view === "commissions") {
    body = <CommissionsBoard rows={commissions} />;
  } else if (view === "clients") {
    const [{ data: ndaData }, { data: revealData }, { data: clientData }, { data: signedData }] = await Promise.all([
      supabase.rpc("admin_nda_overview"),
      supabase.rpc("admin_reveal_overview"),
      supabase.from("clients").select("id, name").order("name", { ascending: true }),
      supabase.rpc("admin_nda_signatures"),
    ]);
    body = <ClientNamesBoard ndas={(ndaData ?? []) as NdaOverviewRow[]} rows={(revealData ?? []) as RevealRow[]} clients={(clientData ?? []) as { id: string; name: string }[]} signed={(signedData ?? []) as SignedRow[]} />;
  } else if (view === "partners") {
    const [{ data: scorecards }, { data: freelancers }] = await Promise.all([
      supabase.rpc("get_vendor_agency_scorecards"),
      supabase.from("profiles").select("id, full_name, email, vendor_agency_id").eq("role", "freelancer").order("full_name", { ascending: true }),
    ]);
    const sc = new Map(((scorecards ?? []) as { agency_id: string; total_submitted: number; placed: number; rejected: number }[]).map((s) => [s.agency_id, s]));
    const unassigned = (freelancers ?? []).filter((p) => !p.vendor_agency_id);
    body = (
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
            <table className="w-full text-[14px] tabular-nums">
              <thead className="border-b border-slate-200 bg-slate-50/70 text-[12px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2 text-left">Partner</th>
                  <th className="px-3 py-2 text-left">Status</th>
                  <th className="px-3 py-2 text-left">Agreement</th>
                  <th className="px-3 py-2 text-left">Roles</th>
                  <th className="px-3 py-2 text-left">Sent / Placed / Rejected</th>
                  <th className="px-3 py-2 text-left">Commission</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {overview.map((o) => {
                  const s = sc.get(o.agency_id);
                  return (
                    <tr key={o.agency_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{o.agency_name}</p>
                        <p className="text-[13px] text-slate-500">{o.contact_email}</p>
                      </td>
                      <td className="px-3 py-2.5"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${tone[o.agency_status] ?? ""}`}>{o.agency_status}</span></td>
                      <td className="px-3 py-2.5 text-[13px] text-slate-600 dark:text-slate-400">
                        {o.agreement_status === "accepted" ? `Accepted ${o.agreement_accepted_at ? when(o.agreement_accepted_at) : ""}` : o.agreement_status === "sent" ? "Waiting" : "Not sent"}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-slate-600 dark:text-slate-400">{o.active_roles}{o.pending_role_applications > 0 && <span className="ml-1 text-amber-700">+{o.pending_role_applications} applied</span>}</td>
                      <td className="px-3 py-2.5 tabular-nums text-slate-600 dark:text-slate-400">{s ? `${s.total_submitted} / ${s.placed} / ${s.rejected}` : `${o.candidates_submitted} / 0 / 0`}</td>
                      <td className="px-3 py-2.5"><EditCommissionControl agencyId={o.agency_id} currentValue={o.commission_percentage} /></td>
                    </tr>
                  );
                })}
                {overview.length === 0 && <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-400">No partners yet.</td></tr>}
              </tbody>
            </table>
          </div>
          {unassigned.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
              <h2 className="mb-1 text-sm font-semibold text-slate-900 dark:text-slate-100">Accounts without a partner company</h2>
              <p className="mb-3 text-[13px] text-slate-400">Created before partners were tracked. Assign each to the right partner.</p>
              <div className="space-y-2">
                {unassigned.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2 dark:border-slate-800">
                    <div className="text-[14px]"><span className="font-medium text-slate-900 dark:text-slate-100">{p.full_name}</span><span className="ml-1.5 text-slate-400">{p.email}</span></div>
                    <AssignAgencyControl profileId={p.id} agencies={overview.map((o) => ({ id: o.agency_id, name: o.agency_name }))} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
          <h2 className="mb-1 text-sm font-semibold text-slate-900 dark:text-slate-100">Invite a partner</h2>
          <p className="mb-3 text-[13px] text-slate-400">Emails a sign-up link. Then send their agreement under Onboarding.</p>
          <InviteAgencyForm />
        </div>
      </div>
    );
  } else {
    const [{ data }, { data: recordData }] = await Promise.all([
      supabase.rpc("admin_partner_candidates", { p_limit: 200 }),
      supabase.rpc("admin_list_partner_submissions", { p_outcome: null, p_limit: 200 }),
    ]);
    const rows = (data ?? []) as CandidateRow[];
    const record = (recordData ?? []) as SubmissionRow[];
    body = (
      <div className="space-y-8">
        <section>
          <h2 className="mb-1 text-[15px] font-semibold text-slate-900 dark:text-slate-100">Every submission ({record.length})</h2>
          <p className="mb-2 text-[13px] text-slate-500">A permanent record of each time a partner sent someone, including the ones blocked as duplicates. It cannot be edited or deleted.</p>
          <SubmissionRecord rows={record} />
        </section>
        <section>
        <h2 className="mb-1 text-[15px] font-semibold text-slate-900 dark:text-slate-100">Candidates on roles ({rows.length})</h2>
        <p className="mb-3 text-[13px] text-slate-500">Everyone partners have sent in. They are ordinary candidates in your main database, so they also show on People and in role pipelines.</p>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
          <table className="w-full text-[14px] tabular-nums">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-[12px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2 text-left">Candidate</th>
                <th className="px-3 py-2 text-left">Role</th>
                <th className="px-3 py-2 text-left">Sent by</th>
                <th className="px-3 py-2 text-left">Stage</th>
                <th className="px-3 py-2 text-left">Sent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((c) => (
                <tr key={`${c.candidate_id}-${c.mandate_id}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <td className="px-3 py-2.5">
                    <Link href={`/candidates/${c.candidate_id}`} className="font-medium text-teal-700 hover:underline dark:text-teal-300">{c.candidate_name}</Link>
                    <p className="text-[13px] text-slate-500">{[c.job_title, c.employer].filter(Boolean).join(" at ")}</p>
                  </td>
                  <td className="px-3 py-2.5"><Link href={`/mandates/${c.mandate_id}`} className="text-slate-700 hover:underline dark:text-slate-300">{c.role_title}</Link></td>
                  <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400">{c.partner_name}{c.agency_name && c.agency_name !== c.partner_name ? <span className="text-slate-400"> · {c.agency_name}</span> : null}</td>
                  <td className="px-3 py-2.5 capitalize text-slate-600 dark:text-slate-400">{c.stage.replace(/_/g, " ")}</td>
                  <td className="px-3 py-2.5 text-slate-500">{when(c.submitted_at)}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-400">No partner has sent a candidate yet.</td></tr>}
            </tbody>
          </table>
        </div>
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1200px] px-5 py-6">
      <h1 className="ros-page-title mb-1">Partners</h1>
      <p className="mb-4 text-[14px] text-slate-500 dark:text-slate-400">Recruitment partners: approvals, getting them started, who is active, and the candidates they send. Open roles to partners, set their commission and guarantee, and see how each shows on the public page, all from the Roles tab.</p>
      <div className="mb-5 flex flex-wrap items-center gap-1">
        {VIEWS.map((v) => (
          <Link key={v.key} href={v.key === "review" ? "/partners" : `/partners?view=${v.key}`} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-medium ${view === v.key ? "bg-teal-50 text-teal-800 ring-1 ring-teal-200 dark:bg-teal-950/40 dark:text-teal-200 dark:ring-teal-800" : "text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"}`}>
            {v.label}
            {(counts[v.key] ?? 0) > 0 && <span className="rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-800">{counts[v.key]}</span>}
          </Link>
        ))}
      </div>
      {body}
    </div>
  );
}
