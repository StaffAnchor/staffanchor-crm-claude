import { NextResponse } from "next/server";
import { requireVoiceStaff } from "@/lib/voice/auth";
import { phoneKey } from "@/lib/whatsapp-bot/engine";
import { buildCohortCsv, COHORT_TRANSFORMATION, type CohortRow } from "@/lib/voice/sarvam";
import type { CallPlan } from "@/lib/voice/plan";

export const runtime = "nodejs";
const UUID = /^[0-9a-f-]{36}$/i;

// The call list for an APPROVED campaign, in the shape Sarvam's campaigns take. A draft, paused or cancelled campaign
// gives nothing. Opt-outs and held numbers are checked again here, and each person is marked as handed over so the same
// list is never exported twice. Admins and recruiters only.
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const who = await requireVoiceStaff();
  if (who instanceof NextResponse) return who;
  if (!["admin", "recruiter"].includes(who.role)) return NextResponse.json({ error: "Only an admin or recruiter can export a call list." }, { status: 403 });
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Bad request" }, { status: 400 });

  const { data: camp } = await who.admin.from("voice_campaigns").select("id, status, name, name_company, role_brief").eq("id", id).maybeSingle();
  const c = camp as { id: string; status: string; name: string; name_company: boolean; role_brief: string | null } | null;
  if (!c) return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
  if (!["approved", "running"].includes(c.status)) return NextResponse.json({ error: "Approve the campaign first. Only an approved campaign can be exported." }, { status: 409 });

  const { data: rows } = await who.admin
    .from("voice_calls")
    .select("id, plan, candidates(full_name, phone, phone_hold, voice_opt_out_at, current_job_title, current_employer, total_experience_years)")
    .eq("campaign_id", id)
    .eq("status", "queued");
  type R = { id: string; plan: CallPlan; candidates: { full_name: string | null; phone: string | null; phone_hold: boolean | null; voice_opt_out_at: string | null; current_job_title: string | null; current_employer: string | null; total_experience_years: number | null } | null };

  const out: CohortRow[] = [];
  const handed: string[] = [];
  let skipped = 0;
  for (const r of (rows ?? []) as unknown as R[]) {
    const cand = r.candidates;
    const key = phoneKey(cand?.phone);
    const noName = !r.plan.firstName || r.plan.firstName === "there";
    if (!cand || cand.voice_opt_out_at || cand.phone_hold || !key || key.length !== 10 || noName) {
      skipped++;
      const reason = cand?.voice_opt_out_at ? "Asked not to be called" : noName && key ? "No name on file, so the agent cannot greet them" : "No usable phone number";
      await who.admin.from("voice_calls").update({ status: cand?.voice_opt_out_at ? "opted_out" : "skipped", skip_reason: reason }).eq("id", r.id);
      continue;
    }
    const summary: string[] = [];
    if (cand.current_job_title || cand.current_employer) summary.push(`Currently ${[cand.current_job_title, cand.current_employer && `at ${cand.current_employer}`].filter(Boolean).join(" ")}`);
    if (cand.total_experience_years != null) summary.push(`About ${cand.total_experience_years} years of experience`);
    out.push({
      phone: `+91${key}`,
      call_id: r.id,
      user_name: r.plan.firstName,
      role_title: r.plan.roleTitle,
      work_location: r.plan.cities.join(" or "),
      // Only when this campaign is allowed to name the company; the agent still keeps it back until the person is open.
      hiring_company: c.name_company ? (r.plan.companyName ?? "") : "",
      candidate_cv_summary: summary.join(". "),
      role_brief: c.role_brief ?? "",
    });
    handed.push(r.id);
  }
  if (handed.length) {
    const now = new Date().toISOString();
    await who.admin.from("voice_calls").update({ status: "dialing", last_attempt_at: now }).in("id", handed);
    await who.admin.from("voice_campaigns").update({ status: "running" }).eq("id", id).eq("status", "approved");
  }
  return NextResponse.json({ ok: true, count: out.length, skipped, name: c.name, csv: buildCohortCsv(out), transformation: COHORT_TRANSFORMATION });
}
