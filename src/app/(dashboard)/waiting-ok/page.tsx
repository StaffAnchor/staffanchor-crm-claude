import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/viewer";
import { OK_SAYS, TURN_STAGES_DONE, okCls, splitTurns, staffNames, turnText, type OkEntry, type TurnRow } from "@/lib/needs-ok";

export const dynamic = "force-dynamic";

type Row = TurnRow & {
  id: string;
  mandate_id: string;
  ok_thread: OkEntry[] | null;
  candidates: { full_name: string | null } | null;
  mandates: { role_title: string | null; client_name: string | null; status: string; is_archived: boolean | null } | null;
};

// Whose turn it is, across all roles. A person leaves this list when they are shared or rejected.
export default async function ToDoPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const me = await getViewer(supabase);
  if (!me || !["admin", "recruiter", "partner"].includes(me.role)) redirect("/home");
  const isAdmin = me.role === "admin";

  const [{ data, error }, { data: people }] = await Promise.all([
    supabase
      .from("candidate_mandate_links")
      .select("id, mandate_id, ok_status, ok_thread, ok_reviewer, ok_asked_by, candidates(full_name), mandates(role_title, client_name, status, is_archived)")
      .in("ok_status", ["waiting", "check", "ok"])
      .eq("in_shortlist", false)
      .not("stage", "in", TURN_STAGES_DONE)
      .order("ok_asked_at", { ascending: true }),
    supabase.from("profiles").select("id, full_name, email, role, can_review"),
  ]);
  const rows = ((data ?? []) as unknown as Row[]).filter((r) => r.mandates && r.mandates.status !== "closed" && !r.mandates.is_archived);
  const names = staffNames(people ?? []);
  const { yours, others, count } = splitTurns(rows, { id: me.id, isAdmin, isReviewer: isAdmin || !!me.can_review });

  const list = (items: Row[]) => (
    <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
      {items.map((r) => {
        const last = r.ok_thread?.[r.ok_thread.length - 1];
        return (
          <li key={r.id}>
            <Link href={`/mandates/${r.mandate_id}?person=${r.id}`} className="block px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">{r.candidates?.full_name ?? "Candidate"}</span>
                <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${okCls[r.ok_status]}`}>{turnText(r, names, me.id)}</span>
              </span>
              <span className="block text-[13px] text-slate-500">{[r.mandates?.role_title, r.mandates?.client_name].filter(Boolean).join(" at ")}</span>
              {last && <span className="mt-1 block text-[13px] text-slate-700 dark:text-slate-300">{last.name?.split(" ")[0]} {OK_SAYS[last.action]}{last.note ? `: ${last.note}` : ""} · {new Date(last.at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}</span>}
            </Link>
          </li>
        );
      })}
    </ul>
  );
  const heading = (title: string, n: number) => (
    <h3 className="mb-2 text-[14px] font-semibold text-slate-700 dark:text-slate-300">{title} <span className="font-normal text-slate-400">{n}</span></h3>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-8 px-5 py-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[22px] font-semibold tracking-tight text-slate-900 dark:text-slate-100">To do</h1>
        <Link href="/agents" className="rounded-lg border border-slate-300 px-3 py-1.5 text-[13px] font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-800">Agents: briefs and chasers</Link>
      </div>
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-[14px] text-rose-700">Couldn&apos;t load the list. Reload to try again.</p>}
      <section className="space-y-5">
        <h2 className="text-[17px] font-bold text-slate-900 dark:text-slate-100">Your turn <span className="font-normal text-slate-400">{count}</span></h2>
        {count === 0 && <p className="text-[14px] text-slate-500">Nothing is waiting on you.</p>}
        {yours.map((g) => (
          <div key={g.title}>
            {heading(g.title, g.rows.length)}
            {list(g.rows)}
          </div>
        ))}
      </section>
      <section>
        <h2 className="mb-2 text-[17px] font-bold text-slate-900 dark:text-slate-100">Waiting on others <span className="font-normal text-slate-400">{others.length}</span></h2>
        {others.length === 0 ? <p className="text-[14px] text-slate-500">Nothing.</p> : list(others)}
      </section>
    </div>
  );
}
