import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { certificateResponse } from "@/lib/partner-nda-server";

// Admin only: the signing record for one partner company's signature on an NDA.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const agency = req.nextUrl.searchParams.get("agency") ?? "";
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { data } = await supabase.rpc("get_nda_signature", { p_nda_id: id, p_agency_id: agency });
  if (!data) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return certificateResponse(data);
}
