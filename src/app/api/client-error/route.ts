import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

// A crash in someone's browser leaves nothing on the server, so the error screen sends it here to be written to the logs.
export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const cut = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
  console.error("CLIENT_CRASH", JSON.stringify({ user: user.id, path: cut(b.path, 200), message: cut(b.message, 400), digest: cut(b.digest, 60), stack: cut(b.stack, 1500), browser: cut(req.headers.get("user-agent"), 200) }));
  return NextResponse.json({ ok: true });
}
