import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { certificateResponse } from "@/lib/partner-nda-server";

// A partner downloads the signing record for an NDA their company signed.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { data: me } = await supabase.from("profiles").select("vendor_agency_id").eq("id", user.id).single();
  if (!me?.vendor_agency_id) return NextResponse.json({ error: "Not available." }, { status: 403 });
  const { data } = await supabase.rpc("get_nda_signature", { p_nda_id: id, p_agency_id: me.vendor_agency_id });
  if (!data) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return certificateResponse(data);
}
