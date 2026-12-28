import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import CreateUserForm from "./create-user-form";
import RoleControl from "./role-control";
import SpecialtiesControl from "./specialties-control";
import PracticesControl from "./practices-control";
import ResetPasswordButton from "./reset-password-button";
import TeamCallsPanel, { type FlaggedCallRow } from "./team-calls-panel";
import TeamActivityCard from "@/components/team-activity-card";
import ReviewerToggle from "./reviewer-toggle";
import SecondRoundRoutingToggle from "./second-round-routing-toggle";

export default async function TeamPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: myProfile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (myProfile?.role !== "admin") {
    redirect("/candidates");
  }

  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, full_name, email, role, created_at, specialties, can_review")
    .order("created_at", { ascending: true });

  const { data: allPracticesRows } = await supabase
    .from("practices")
    .select("id, slug, name, group_name")
    .order("sort_order", { ascending: true });
  const { data: recruiterPracticeRows } = await supabase
    .from("recruiter_practices")
    .select("user_id, practice_id");
  const { data: secondRoundRoutingRows } = await supabase.from("call_second_round_routing").select("user_id");
  const secondRoundRoutingIds = new Set((secondRoundRoutingRows ?? []).map((r) => r.user_id));
  const practicesByUser = new Map<string, string[]>();
  for (const row of recruiterPracticeRows ?? []) {
    const list = practicesByUser.get(row.user_id) ?? [];
    list.push(row.practice_id);
    practicesByUser.set(row.user_id, list);
  }

  // Same open/snoozed-due filter as get_my_inbox() -- admins query
  // recruiter_inbox directly here (is_staff() RLS covers full-table SELECT)
  // rather than through the RPC, since this needs every recruiter's rows at
  // once, not just the signed-in user's.
  const nowIso = new Date().toISOString();
  const { data: flaggedCallRows } = await supabase
    .from("recruiter_inbox")
    .select(
      "id, recruiter_id, candidate_id, mandate_id, call_round, created_at, candidates(id, full_name, category, sub_domain, current_fixed_ctc, notice_period), mandates(id, role_title, client_name)"
    )
    .eq("task_type", "CANDIDATE_CALL_REQUEST")
    .not("recruiter_id", "is", null)
    .or(`status.eq.open,and(status.eq.snoozed,snoozed_until.lte.${nowIso})`);

  // Same "pending only" rule as get_my_inbox() / the header bell: a flag
  // raised before the candidate was rejected or pulled back off THIS
  // mandate is stale the moment that happens, so it's dropped here rather
  // than left inflating an admin's view of a recruiter's workload. One
  // extra query (rather than a join in the .select() above) because
  // PostgREST can't filter recruiter_inbox rows on a column that lives on
  // a *different* link row than the one it embeds.
  const flaggedMandateIds = Array.from(new Set((flaggedCallRows ?? []).map((r) => r.mandate_id).filter(Boolean)));
  const flaggedCandidateIds = Array.from(new Set((flaggedCallRows ?? []).map((r) => r.candidate_id).filter(Boolean)));
  const { data: linkStageRows } = flaggedMandateIds.length
    ? await supabase
        .from("candidate_mandate_links")
        .select("candidate_id, mandate_id, stage")
        .in("mandate_id", flaggedMandateIds)
        .in("candidate_id", flaggedCandidateIds)
    : { data: [] as { candidate_id: string; mandate_id: string; stage: string }[] };
  const stageByLink = new Map((linkStageRows ?? []).map((l) => [`${l.candidate_id}:${l.mandate_id}`, l.stage]));

  const profileById = new Map((profiles ?? []).map((p) => [p.id, p]));
  const flaggedCalls: FlaggedCallRow[] = (flaggedCallRows ?? [])
    .filter((r) => {
      const stage = stageByLink.get(`${r.candidate_id}:${r.mandate_id}`);
      return stage !== "rejected" && stage !== "pulled_back";
    })
    .map((r) => {
      const candidate = r.candidates as unknown as {
        id: string;
        full_name: string | null;
        category: string | null;
        sub_domain: string | null;
        current_fixed_ctc: number | null;
        notice_period: string | null;
      } | null;
      const mandate = r.mandates as unknown as { id: string; role_title: string | null; client_name: string | null } | null;
      const recruiter = profileById.get(r.recruiter_id as string);
      return {
        id: r.id,
        recruiter_id: r.recruiter_id as string,
        recruiter_name: recruiter?.full_name?.trim() || recruiter?.email || "Unknown",
        candidate_id: candidate?.id ?? null,
        candidate_name: candidate?.full_name ?? null,
        candidate_category: candidate?.category ?? null,
        candidate_sub_domain: candidate?.sub_domain ?? null,
        candidate_current_fixed_ctc: candidate?.current_fixed_ctc ?? null,
        candidate_notice_period: candidate?.notice_period ?? null,
        mandate_id: mandate?.id ?? null,
        mandate_role_title: mandate?.role_title ?? null,
        mandate_client_name: mandate?.client_name ?? null,
        call_round: r.call_round as string | null,
        link_stage: stageByLink.get(`${r.candidate_id}:${r.mandate_id}`) ?? null,
        created_at: r.created_at,
      };
    });

  return (
    <div className="max-w-[1500px] mx-auto px-5 py-8 grid grid-cols-3 gap-6">
      <div className="col-span-3">
        <TeamActivityCard supabase={supabase} />
      </div>
      <div className="col-span-2">
        <h1 className="ros-page-title mb-1">Team</h1>
        <p className="text-[14px] text-slate-500 dark:text-slate-400 mb-4">
          Recruiters, admins, and freelancers who can access this CRM.
        </p>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
          <table className="w-full text-sm tabular-nums">
            <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400 text-[12px] font-medium">
              <tr>
                <th className="text-left px-4 py-2.5">Name</th>
                <th className="text-left px-4 py-2.5">Email</th>
                <th className="text-left px-4 py-2.5">Role</th>
                <th className="text-left px-4 py-2.5">Specialty</th>
                <th className="text-left px-4 py-2.5">Practices</th>
                <th className="text-left px-4 py-2.5">2nd Round Calls</th>
                <th className="text-left px-4 py-2.5">Password</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(profiles ?? []).map((p) => (
                <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 dark:bg-slate-800/50">
                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{p.full_name}</td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{p.email}</td>
                  <td className="px-4 py-3">
                    <RoleControl userId={p.id} currentRole={p.role} disabled={p.id === user.id} />
                  </td>
                  <td className="px-4 py-3">
                    <SpecialtiesControl userId={p.id} currentSpecialties={p.specialties ?? []} />
                  </td>
                  <td className="px-4 py-3">
                    <PracticesControl
                      userId={p.id}
                      allPractices={(allPracticesRows ?? []) as never}
                      currentPracticeIds={practicesByUser.get(p.id) ?? []}
                    />
                  </td>
                  <td className="px-4 py-3">
                    <ReviewerToggle userId={p.id} role={p.role} initialChecked={!!p.can_review} />
                    <SecondRoundRoutingToggle userId={p.id} initialChecked={secondRoundRoutingIds.has(p.id)} />
                  </td>
                  <td className="px-4 py-3">
                    <ResetPasswordButton userId={p.id} name={p.full_name ?? p.email} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-6">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">Add team member</h2>
          <CreateUserForm />
        </div>
        <div className="mt-6">
          <TeamCallsPanel rows={flaggedCalls} />
        </div>
      </div>
    </div>
  );
}
