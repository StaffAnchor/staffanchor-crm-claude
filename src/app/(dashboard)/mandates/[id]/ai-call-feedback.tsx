import Link from "next/link";
import { Phone } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import type { VoiceOutcome, VoiceVerdict } from "@/lib/voice/read";

// What the AI recruiter found out, for this role only: who a person should call now, who is a judgement call, who is
// waiting on a callback or a better number, and who should be left alone, each with the reason. Shown above the pipeline
// once any call has been read. It only reads; the verdict itself is made when a call is read.

type Row = { candidate_id: string; created_at: string; outcome: VoiceOutcome | null; candidates: { full_name: string | null } | { full_name: string | null }[] | null };
type Group = { key: string; title: string; hint: string; decisions: VoiceVerdict["decision"][]; dot: string; tone: string };

const GROUPS: Group[] = [
  { key: "call", title: "Call now", hint: "The agent found a strong fit with nothing to check.", decisions: ["call_now"], dot: "bg-emerald-500", tone: "text-emerald-800 dark:text-emerald-300" },
  { key: "review", title: "Not sure, you decide", hint: "Qualified with points to check, or the call was unclear.", decisions: ["review"], dot: "bg-amber-500", tone: "text-amber-800 dark:text-amber-300" },
  { key: "wait", title: "Wait", hint: "A callback is booked, or the agent will try again, or the number needs checking.", decisions: ["callback", "agent_retry", "check_number"], dot: "bg-slate-400", tone: "text-slate-700 dark:text-slate-300" },
  { key: "skip", title: "Do not call", hint: "Not looking for a change, missed the must-haves, or asked not to be called.", decisions: ["drop", "never"], dot: "bg-rose-400", tone: "text-rose-800 dark:text-rose-300" },
];

type Line = { id: string; name: string; verdict: VoiceVerdict };

// One line per person: their latest call that produced a verdict. A problem here must never take the role page down.
async function load(mandateId: string): Promise<Line[]> {
  try {
    const supabase = await createClient();
    const [{ data: calls }, { data: links }] = await Promise.all([
      supabase.from("voice_calls").select("candidate_id, created_at, outcome, candidates(full_name)").eq("mandate_id", mandateId).not("outcome", "is", null).order("created_at", { ascending: false }),
      supabase.from("candidate_mandate_links").select("id, candidate_id").eq("mandate_id", mandateId),
    ]);
    const seen = new Set<string>();
    const out: Line[] = [];
    const linkOf = new Map(((links ?? []) as { id: string; candidate_id: string }[]).map((l) => [l.candidate_id, l.id]));
    for (const c of (calls ?? []) as unknown as Row[]) {
      const v = c.outcome?.verdict;
      if (!v || seen.has(c.candidate_id)) continue;
      seen.add(c.candidate_id);
      const cand = Array.isArray(c.candidates) ? c.candidates[0] : c.candidates;
      out.push({ id: linkOf.get(c.candidate_id) ?? "", name: cand?.full_name ?? "Candidate", verdict: v });
    }
    return out;
  } catch (e) {
    console.error("AI call feedback failed", e);
    return [];
  }
}

export default async function AiCallFeedback({ mandateId }: { mandateId: string }) {
  const latest = await load(mandateId);
  if (latest.length === 0) return null;
  const need = latest.filter((l) => l.verdict.decision === "call_now" || l.verdict.decision === "review").length;
  return (
    <section className="mb-4 rounded-ros-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900" aria-label="AI call feedback">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="inline-flex items-center gap-2 text-[16px] font-semibold text-slate-900 dark:text-slate-100"><Phone className="h-4 w-4 text-teal-600" /> What the AI recruiter found</h3>
        <p className="text-[13px] text-slate-500">{latest.length} {latest.length === 1 ? "person" : "people"} called{need ? ` · ${need} for you to look at` : ""}</p>
      </div>
      <div className="mt-3 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {GROUPS.map((g) => {
          const rows = latest.filter((l) => g.decisions.includes(l.verdict.decision));
          return (
            <div key={g.key} className="min-w-0">
              <p className={`flex items-center gap-2 text-[13px] font-semibold ${g.tone}`}><span className={`h-2 w-2 rounded-full ${g.dot}`} />{g.title}<span className="font-normal tabular-nums text-slate-400">{rows.length}</span></p>
              <p className="mt-0.5 text-[12px] text-slate-500">{g.hint}</p>
              {rows.length === 0 ? (
                <p className="mt-2 text-[13px] text-slate-400">No one.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {rows.map((r) => (
                    <li key={r.id + r.name} className="text-[13px] leading-snug">
                      {r.id ? <Link href={`?person=${r.id}`} scroll={false} className="font-medium text-slate-900 underline-offset-2 hover:underline dark:text-slate-100">{r.name}</Link> : <span className="font-medium">{r.name}</span>}
                      <span className="block text-slate-600 dark:text-slate-400">{r.verdict.headline}{r.verdict.why.length ? `: ${r.verdict.why.slice(0, 2).join("; ")}` : ""}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
