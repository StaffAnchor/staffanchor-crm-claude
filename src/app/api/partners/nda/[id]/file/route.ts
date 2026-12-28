import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ndaFileResponse } from "@/lib/partner-nda-server";

// Admin only: open an NDA file.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (me?.role !== "admin") return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  return ndaFileResponse(id);
}
