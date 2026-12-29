import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/viewer";
import { chaserQueue } from "@/lib/agents/chaser";
import { aiCallList } from "@/lib/agents/ai-calls";
import AgentsView, { type Screening } from "./agents-view";

export const dynamic = "force-dynamic";

// Two helpers that do the reading and the remembering so the team can do the talking. The Screener writes a short brief for
// each new applicant; the Chaser lists who went quiet. Neither contacts anyone: a message goes out only when a person sends it.
export default async function AgentsPage() {
  const supabase = await createClient();
  const me = await getViewer(supabase);
  if (!me) redirect("/login");
  if (!["admin", "recruiter", "partner"].includes(me.role)) redirect("/home");

  const { data: snoozeRows } = await supabase.from("agent_snoozes").select("key").eq("user_id", me.id).gt("until", new Date().toISOString());
  const snoozedKeys = new Set(((snoozeRows ?? []) as { key: string }[]).map((s) => s.key));
  const [{ data: screenings, error }, chase, aiCalls] = await Promise.all([
    supabase
      .from("agent_screenings")
      .select("id, link_id, mandate_id, verdict, action, headline, strengths, gaps, questions, by_ai, created_at, candidates(full_name, current_job_title, current_employer, total_experience_years), mandates(role_title, status)")
      .eq("status", "open")
      .order("created_at", { ascending: false })
      .limit(80),
    chaserQueue(supabase, me.id),
    aiCallList(supabase, snoozedKeys),
  ]);
  const open = ((screenings ?? []) as unknown as Screening[]).filter((s) => s.mandates?.status === "open");

  return <AgentsView screenings={open} chase={chase.items.filter((c) => c.kind !== "voice_call_now" && c.kind !== "voice_review")} snoozed={chase.snoozed} aiCalls={aiCalls.items} aiHidden={aiCalls.hidden} loadError={!!error} />;
}
