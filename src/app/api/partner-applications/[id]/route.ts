import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { emailPartnerDecision } from "@/lib/partner-mail";

export const runtime = "nodejs";

// Approve or decline a partner's application for a role. Approving gives them the role with the terms it was opened on.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { data: p } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (p?.role !== "admin") return NextResponse.json({ error: "Only an admin can decide on an application." }, { status: 403 });

  const b = await req.json().catch(() => ({}));
  if (typeof b.approve !== "boolean") return NextResponse.json({ error: "Say whether to approve or decline." }, { status: 400 });
  const note = typeof b.note === "string" && b.note.trim() ? b.note.trim().slice(0, 500) : null;

  const { data, error } = await supabase.rpc("admin_decide_partner_application", { p_id: id, p_approve: b.approve, p_note: note });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  const r = data as { approved: boolean; partner_email: string | null; partner_name: string | null; role_title: string };
  let emailed = false;
  if (r.partner_email) {
    try {
      await emailPartnerDecision({ email: r.partner_email, name: r.partner_name }, r.role_title, r.approved, note);
      emailed = true;
    } catch {
      /* the decision stands; they see it in the portal */
    }
  }
  return NextResponse.json({ ok: true, approved: r.approved, emailed });
}
