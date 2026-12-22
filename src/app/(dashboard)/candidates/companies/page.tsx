import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import CandidatesSubNav from "../candidates-sub-nav";
import StageSelect from "./stage-select";

export const dynamic = "force-dynamic";

type Row = { employer_key: string; name: string; people: number; stage: string | null };

// Admin only: give each company a funding stage, biggest first. The People filter and the stage tag read from here.
export default async function CompanyStagesPage({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const { all } = await searchParams;
  const showAll = all === "1";
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (me?.role !== "admin") redirect("/candidates");

  const { data, error } = await supabase.rpc("company_stage_queue", { p_limit: 150, p_only_unlabelled: !showAll });
  const rows = (data ?? []) as Row[];

  return (
    <div>
      <CandidatesSubNav />
      <div className="mb-4">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Company funding stages</h1>
        <p className="mt-1 max-w-2xl text-[14px] text-slate-500 dark:text-slate-400">
          Set the stage once and every person who works or last worked there gets tagged, so you can filter People by funding stage. Leave a company blank if you are not sure.
        </p>
        <div className="mt-2 flex items-center gap-3 text-[13px]">
          <Link href={showAll ? "/candidates/companies" : "/candidates/companies?all=1"} className="font-medium text-teal-700 hover:underline dark:text-teal-300">
            {showAll ? "Show only companies without a stage" : "Show companies that already have a stage"}
          </Link>
          <Link href="/candidates" className="text-slate-500 hover:underline">Back to People</Link>
        </div>
      </div>
      {error ? (
        <p className="text-sm text-slate-500">Company stages are not set up yet.</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-slate-500">Every company with people has a stage.</p>
      ) : (
        <div className="divide-y divide-slate-100 rounded-ros-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-700 dark:bg-slate-900">
          {rows.map((r) => (
            <div key={r.employer_key} className="flex items-center gap-3 px-4 py-2.5">
              <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-slate-800 dark:text-slate-100">{r.name}</span>
              <span className="w-24 shrink-0 text-right text-[13px] text-slate-500">{r.people} {r.people === 1 ? "person" : "people"}</span>
              <StageSelect employerKey={r.employer_key} name={r.name} stage={r.stage} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
