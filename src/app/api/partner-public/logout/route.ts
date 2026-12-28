import { NextResponse } from "next/server";
import { PARTNER_COOKIE } from "@/lib/partner-public";

export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set({ name: PARTNER_COOKIE, value: "", path: "/", maxAge: 0 });
  return res;
}
