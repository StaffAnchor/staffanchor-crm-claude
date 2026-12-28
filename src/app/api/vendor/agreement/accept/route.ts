import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// A partner accepts the agreement by typing their full name. We record the time and the address they came from.
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  if (typeof body.id !== "string" || typeof body.name !== "string") return NextResponse.json({ error: "Missing details" }, { status: 400 });
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null;
  const { error } = await supabase.rpc("partner_accept_agreement", { p_id: body.id, p_name: body.name, p_ip: ip });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
