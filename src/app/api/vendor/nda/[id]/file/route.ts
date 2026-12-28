import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ndaFileResponse } from "@/lib/partner-nda-server";

// A partner opens an NDA they are asked to sign, or one they signed. The database decides whether they may.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { data: ok } = await supabase.rpc("partner_can_read_nda", { p_nda_id: id });
  if (!ok) return NextResponse.json({ error: "Not available." }, { status: 403 });
  return ndaFileResponse(id);
}
