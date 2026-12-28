import type { Metadata } from "next";
import { adminDb } from "@/lib/pro-sessions/core";
import { visitorState } from "@/lib/partner-public";
import PartnerNetwork, { type PublicRole, type RoleBrief } from "./partner-network";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "StaffAnchor Partner Network | Recruitment roles you can fill",
  description: "Pick sales and leadership roles from StaffAnchor, submit candidates, and earn a commission on every hire after the guarantee period.",
  openGraph: {
    title: "StaffAnchor Partner Network",
    description: "Live sales and leadership mandates for recruiters and talent partners. Free to join. Earn a share of the placement fee on every hire.",
    url: "https://vendors.staffanchor.com",
    siteName: "StaffAnchor",
    type: "website",
  },
};

// The public page. Anyone sees the basic roles. Commission and payout details come only after the visitor has verified their
// email and uploaded a CV: the server leaves those fields out otherwise, so they never reach the browser.
export default async function PartnerNetworkPage() {
  const state = await visitorState();
  const member = state.stage === "member";
  const db = adminDb();
  const { data } = db ? await db.rpc("get_public_partner_roles", { p_include_payout: member }) : { data: [] };
  const roles = ((data ?? []) as PublicRole[]).map((r) => ({ ...r, budget_min: r.budget_min === null ? null : Number(r.budget_min), budget_max: r.budget_max === null ? null : Number(r.budget_max), commission_pct: r.commission_pct === null ? null : Number(r.commission_pct) }));

  // The practical brief and full JD for each role. Public, and never names the client; the payout is not in it.
  const { data: briefData } = db ? await db.rpc("get_public_partner_briefs") : { data: [] };
  const briefs: Record<string, RoleBrief> = {};
  for (const b of (briefData ?? []) as { mandate_id: string; brief: RoleBrief }[]) briefs[b.mandate_id] = b.brief;

  let applied: string[] = [];
  if (db && state.stage === "member") {
    const { data: mine } = await db.from("partner_role_interests").select("mandate_id").eq("application_id", state.applicationId);
    applied = (mine ?? []).map((m: { mandate_id: string }) => m.mandate_id);
  }
  return <PartnerNetwork roles={roles} state={state.stage === "member" ? { stage: "member", name: state.name, email: state.email } : state} applied={applied} briefs={briefs} />;
}
