import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { emailPartnerRoleOpen } from "@/lib/partner-mail";

export const runtime = "nodejs";

async function adminClient() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { supabase, error: NextResponse.json({ error: "Not signed in" }, { status: 401 }) };
  const { data: p } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (p?.role !== "admin") return { supabase, error: NextResponse.json({ error: "Only an admin can change partner access." }, { status: 403 }) };
  return { supabase, error: null };
}

// The current partner settings for one role, the partners who could be picked, and every application for it.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, error } = await adminClient();
  if (error) return error;
  const [{ data: mandate }, { data: partners }, { data: invites }, { data: applications }, { count: assigned }] = await Promise.all([
    supabase.from("mandates").select("status, partner_visibility, partner_commission_pct, partner_guarantee_days, partner_apply_deadline, partner_max_submissions, partner_published_at").eq("id", id).single(),
    supabase.from("profiles").select("id, full_name, email").eq("role", "freelancer").order("full_name", { ascending: true }),
    supabase.from("mandate_partner_invites").select("partner_id").eq("mandate_id", id),
    supabase.rpc("admin_list_partner_applications", { p_mandate_id: id, p_status: null }),
    supabase.from("mandate_assignments").select("freelancer_id", { count: "exact", head: true }).eq("mandate_id", id),
  ]);
  if (!mandate) return NextResponse.json({ error: "Role not found" }, { status: 404 });
  const apps = (applications ?? []) as unknown[];
  return NextResponse.json({
    mandate,
    partners: partners ?? [],
    invitedIds: (invites ?? []).map((i) => i.partner_id),
    applications: apps,
    locked: apps.length > 0 || (assigned ?? 0) > 0,
  });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, error } = await adminClient();
  if (error) return error;
  const b = await req.json().catch(() => ({}));
  const visibility = String(b.visibility ?? "");
  const commission = b.commission === null || b.commission === undefined || b.commission === "" ? null : Number(b.commission);
  const guarantee = b.guarantee === null || b.guarantee === undefined || b.guarantee === "" ? null : Number(b.guarantee);
  const max = b.max === null || b.max === undefined || b.max === "" ? null : Number(b.max);
  const deadline = typeof b.deadline === "string" && b.deadline ? b.deadline : null;
  const partnerIds: string[] = Array.isArray(b.partnerIds) ? b.partnerIds.filter((x: unknown) => typeof x === "string") : [];
  if ((commission !== null && !Number.isFinite(commission)) || (guarantee !== null && !Number.isFinite(guarantee)) || (max !== null && (!Number.isInteger(max) || max < 1))) {
    return NextResponse.json({ error: "Check the numbers you entered." }, { status: 400 });
  }

  const { data, error: rpcError } = await supabase.rpc("admin_set_partner_access", {
    p_mandate_id: id, p_visibility: visibility, p_commission: commission, p_guarantee: guarantee,
    p_deadline: deadline, p_max: max, p_partner_ids: partnerIds,
  });
  if (rpcError) return NextResponse.json({ error: rpcError.message }, { status: 400 });

  // Email the partners who can see the role for the first time. A failed email never undoes the change.
  const result = data as { role_title: string; notified: { email: string; name: string | null }[] };
  let emailed = 0;
  if (visibility !== "internal" && commission !== null && guarantee !== null) {
    for (const p of result.notified ?? []) {
      try {
        await emailPartnerRoleOpen(p, result.role_title, commission, guarantee);
        emailed += 1;
      } catch {
        /* they still see it in the portal */
      }
    }
  }
  return NextResponse.json({ ok: true, notified: result.notified?.length ?? 0, emailed });
}
