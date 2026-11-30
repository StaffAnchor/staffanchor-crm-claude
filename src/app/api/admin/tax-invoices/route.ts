import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/pro-sessions/admin-auth";
import { adminDb } from "@/lib/pro-sessions/core";
import { loadTaxInvoices } from "@/lib/tax-invoices";

export const dynamic = "force-dynamic";

// Admin only. Gives short-lived download links for the tax invoices asked for by key; file paths are never taken from the browser.
export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const db = adminDb();
  if (!db) return NextResponse.json({ ok: false, error: "Not configured" }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { keys?: unknown };
  const keys = new Set(Array.isArray(body.keys) ? body.keys.filter((k): k is string => typeof k === "string").slice(0, 500) : []);
  if (!keys.size) return NextResponse.json({ ok: false, error: "Nothing picked." }, { status: 400 });

  const rows = (await loadTaxInvoices(db)).filter((r) => keys.has(r.key) && r.path);
  if (!rows.length) return NextResponse.json({ ok: false, error: "No invoice file found." }, { status: 404 });
  const { data, error } = await db.storage.from("invoices").createSignedUrls(rows.map((r) => r.path as string), 600);
  if (error || !data) return NextResponse.json({ ok: false, error: error?.message ?? "Couldn't open the files." }, { status: 500 });
  const byPath = new Map(data.map((d) => [d.path, d.signedUrl]));
  return NextResponse.json({ ok: true, files: rows.map((r) => ({ key: r.key, url: byPath.get(r.path as string) ?? null })) });
}
