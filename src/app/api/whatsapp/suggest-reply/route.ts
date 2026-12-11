import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { generateReplyDraft } from "@/lib/generate-reply-draft";

// A suggested WhatsApp reply for the Inbox: drafted from the recent messages in one chat, for the recruiter to read, edit and
// send. Read-only: nothing is sent or saved here. Works for people with no profile too (it only needs the messages).
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const body = (await req.json().catch(() => null)) as { name?: string; candidateId?: string | null; messages?: { direction?: string; body?: string; at?: string }[] } | null;
  const raw = Array.isArray(body?.messages) ? body!.messages!.slice(-10) : [];
  const history = raw
    .filter((m) => (m.direction === "inbound" || m.direction === "outbound") && typeof m.body === "string" && m.body.trim())
    .map((m) => ({ direction: m.direction as "inbound" | "outbound", body: (m.body as string).slice(0, 600), at: typeof m.at === "string" ? m.at : "" }));
  if (!history.length || history[history.length - 1].direction !== "inbound") {
    return NextResponse.json({ error: "Nothing to reply to." }, { status: 400 });
  }

  let role: { role_title: string; client_name: string } | null = null;
  if (typeof body?.candidateId === "string" && body.candidateId) {
    const { data: link } = await supabase
      .from("candidate_mandate_links")
      .select("mandates(role_title, client_name)")
      .eq("candidate_id", body.candidateId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    role = (link?.mandates as unknown as { role_title: string; client_name: string } | null) ?? null;
  }

  const result = await generateReplyDraft({
    candidate_name: (typeof body?.name === "string" && body.name.trim()) || "the person",
    role_title: role?.role_title ?? null,
    client_name: role?.client_name ?? null,
    history,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ draft: result.draft });
}
