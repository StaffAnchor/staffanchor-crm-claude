import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { signedCopyResponse } from "@/lib/partner-nda-server";

// Admin: the finished, signed NDA for one partner company.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const agency = req.nextUrl.searchParams.get("agency") ?? "";
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (me?.role !== "admin") return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const { data } = await supabase.rpc("get_nda_signature", { p_nda_id: id, p_agency_id: agency });
  return signedCopyResponse(data, req.nextUrl.searchParams.get("download") === "1");
}
