import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { OK_SAYS, okChip, reviewersFrom, type OkEntry, type OkStatus } from "@/lib/needs-ok";

export const dynamic = "force-dynamic";

type Row = {
  id: string;
  mandate_id: string;
  ok_status: OkStatus;
  ok_thread: OkEntry[] | null;
  ok_asked_at: string | null;
  ok_reviewer: string | null;
  candidates: { full_name: string | null; current_job_title: string | null; current_employer: string | null } | null;
  mandates: { role_title: string | null; client_name: string | null } | null;
};

// Everyone waiting on an approval, or sent back to be checked, across all roles. Longest waiting first.
export default async function WaitingOkPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: me } = await supabase.from("profiles").select("role, can_review").eq("id", user.id).single();
  if (!me || !["admin", "recruiter", "partner"].includes(me.role)) redirect("/home");
  const isAdmin = me.role === "admin";
  const isReviewer = isAdmin || !!me.can_review;

  const { data, error } = await supabase
    .from("candidate_mandate_links")
    .select("id, mandate_id, ok_status, ok_thread, ok_asked_at, ok_reviewer, candidates(full_name, current_job_title, current_employer), mandates(role_title, client_name)")
    .in("ok_status", ["waiting", "check"])
    .eq("in_shortlist", false)
    .not("stage", "in", "(rejected,pulled_back)")
    .order("ok_asked_at", { ascending: true });
  const rows = (data ?? []) as unknown as Row[];
  const { data: people } = await supabase.from("profiles").select("id, full_name, email, role, can_review");
  const names = new Map(reviewersFrom(people ?? []).map((r) => [r.id, r.name]));
  const waiting = rows.filter((r) => r.ok_status === "waiting");
  const check = rows.filter((r) => r.ok_status === "check");
  const mine = waiting.filter((r) => isAdmin || r.ok_reviewer === user.id);
  const groups = isReviewer
    ? [{ title: "Waiting for your OK", rows: mine }, { title: "Sent back to be checked", rows: isAdmin ? check : check.filter((r) => r.ok_reviewer === user.id) }]
    : [{ title: "To check", rows: check }, { title: "Waiting for an OK", rows: waiting }];

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-5 py-6">
      <h1 className="text-[22px] font-semibold tracking-tight text-slate-900 dark:text-slate-100">Approvals</h1>
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-[14px] text-rose-700">Couldn&apos;t load the list. Reload to try again.</p>}
      {groups.map((g) => (
        <section key={g.title}>
          <h2 className="mb-2 text-[15px] font-semibold text-slate-800 dark:text-slate-200">{g.title} <span className="font-normal text-slate-400">{g.rows.length}</span></h2>
          {g.rows.length === 0 ? (
            <p className="text-[14px] text-slate-500">Nobody.</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
              {g.rows.map((r) => {
                const last = r.ok_thread?.[r.ok_thread.length - 1];
                return (
                  <li key={r.id}>
                    <Link href={`/mandates/${r.mandate_id}?person=${r.id}`} className="block px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <span className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">{r.candidates?.full_name ?? "Candidate"}</span>
                        <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${okChip[r.ok_status].cls}`}>{okChip[r.ok_status].text}</span>
                      </span>
                      <span className="block text-[13px] text-slate-500">{[r.mandates?.role_title, r.mandates?.client_name].filter(Boolean).join(" at ")}{r.ok_reviewer && r.ok_reviewer !== user.id && names.get(r.ok_reviewer) ? ` · Reviewer: ${names.get(r.ok_reviewer)}` : ""}</span>
                      {last && <span className="mt-1 block text-[13px] text-slate-700 dark:text-slate-300">{last.name?.split(" ")[0]} {OK_SAYS[last.action]}{last.note ? `: ${last.note}` : ""} · {new Date(last.at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
