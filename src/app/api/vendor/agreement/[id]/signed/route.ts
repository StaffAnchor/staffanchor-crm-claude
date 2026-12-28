import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { pdfResponse, serviceClient } from "@/lib/partner-nda-server";

// The finished, signed agreement. A partner can open their own; an admin can open any (row access decides, so nobody sees another partner's).
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { data: a } = await supabase.from("partner_agreements").select("title, signed_file_path").eq("id", id).maybeSingle();
  const admin = serviceClient();
  if (!a?.signed_file_path || !admin) return NextResponse.json({ error: "No signed copy is stored for this agreement." }, { status: 404 });
  const { data: file } = await admin.storage.from("partner-ndas").download(a.signed_file_path);
  if (!file) return NextResponse.json({ error: "The signed copy could not be found." }, { status: 404 });
  return pdfResponse(Buffer.from(await file.arrayBuffer()), `${a.title} (signed)`, req.nextUrl.searchParams.get("download") === "1");
}
