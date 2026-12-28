import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { NDA_TEXT_FINGERPRINT, NDA_TITLE, NDA_VERSION } from "@/lib/partner-nda-text";

// Admin only: puts the standard partner NDA (written in the system) in use. Partners are asked to sign this version.
export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (me?.role !== "admin") return NextResponse.json({ error: "Only an admin can do this." }, { status: 403 });
  const { error } = await supabase.rpc("admin_upsert_partner_nda", {
    p_kind: "general", p_client_id: null, p_title: NDA_TITLE, p_file_path: `generated:${NDA_VERSION}`, p_sha: NDA_TEXT_FINGERPRINT,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
