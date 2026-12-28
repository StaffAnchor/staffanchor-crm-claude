import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { serviceClient, sha256 } from "@/lib/partner-nda-server";

const MAX_BYTES = 4 * 1024 * 1024; // NDAs are small; the database's file storage is limited.

// Admin only: uploads an NDA PDF. A new upload replaces the current one of the same kind (general, or one client's), so partners sign the new version.
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (me?.role !== "admin") return NextResponse.json({ error: "Only an admin can upload an NDA." }, { status: 403 });

  const form = await req.formData();
  const file = form.get("file");
  const kind = String(form.get("kind") ?? "");
  const clientId = String(form.get("clientId") ?? "") || null;
  const title = String(form.get("title") ?? "");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose the NDA file." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "The file is too large. Keep it under 4 MB." }, { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") return NextResponse.json({ error: "The NDA must be a PDF." }, { status: 400 });

  const admin = serviceClient();
  if (!admin) return NextResponse.json({ error: "Uploads are not available right now." }, { status: 500 });
  const hash = sha256(bytes);
  const path = `${kind === "client" ? `client/${clientId}` : "general"}/${Date.now()}-${hash.slice(0, 8)}.pdf`;
  const { error: upErr } = await admin.storage.from("partner-ndas").upload(path, bytes, { contentType: "application/pdf" });
  if (upErr) return NextResponse.json({ error: "The file could not be saved." }, { status: 500 });

  const { error } = await supabase.rpc("admin_upsert_partner_nda", { p_kind: kind, p_client_id: clientId, p_title: title, p_file_path: path, p_sha: hash });
  if (error) {
    await admin.storage.from("partner-ndas").remove([path]);
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
