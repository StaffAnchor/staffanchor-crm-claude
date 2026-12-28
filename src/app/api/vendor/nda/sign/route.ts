import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { friendlyVendorError } from "@/lib/friendly-error";

// A partner signs an NDA. The server adds the network address, so the record carries something the partner cannot type in.
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { ndaId?: string; name?: string; signature?: string };
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null;
  const { data, error } = await supabase.rpc("partner_sign_nda", { p_nda_id: b.ndaId, p_name: b.name ?? "", p_signature: b.signature ?? "", p_ip: ip });
  if (error) return NextResponse.json({ error: friendlyVendorError(error.message, "nda-sign") }, { status: 400 });
  return NextResponse.json(data);
}
