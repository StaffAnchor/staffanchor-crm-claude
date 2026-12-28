import crypto from "crypto";
import { cookies } from "next/headers";
import { adminDb } from "@/lib/pro-sessions/core";

// The public partner page (vendors.staffanchor.com): visitors register with an emailed code, upload a CV, and only then see
// payout details. There is no staff or partner login here, so a signed cookie names the registration, the same idea as the
// Sales Leaders Lab sign-in. The server decides what a visitor may see; the browser is never trusted.
const SECRET = `partner-public:${process.env.SUPABASE_SERVICE_ROLE_KEY ?? ""}`;
export const PARTNER_COOKIE = "pn_session";
export const PARTNER_MAX_AGE = 60 * 60 * 24 * 30;

export const hashCode = (email: string, code: string) => crypto.createHmac("sha256", SECRET).update(`${email.toLowerCase()}:${code}`).digest("hex");
export const newCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, "0");

export function signSession(registrationId: string): string {
  const payload = `${registrationId}:${Date.now() + PARTNER_MAX_AGE * 1000}`;
  return `${Buffer.from(payload).toString("base64url")}.${crypto.createHmac("sha256", SECRET).update(payload).digest("hex")}`;
}

export function verifySession(value: string | undefined): string | null {
  if (!value) return null;
  const [b64, mac] = value.split(".");
  if (!b64 || !mac) return null;
  const payload = Buffer.from(b64, "base64url").toString();
  const expect = crypto.createHmac("sha256", SECRET).update(payload).digest("hex");
  if (mac.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expect))) return null;
  const [id, exp] = payload.split(":");
  return Number(exp) > Date.now() ? id : null;
}

export type Registration = {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  email_verified_at: string | null;
  completed_at: string | null;
  vendor_application_id: string | null;
};

/** Where the visitor stands: not registered, email verified but CV missing, or fully registered. */
export type VisitorState = { stage: "visitor" } | { stage: "verified"; name: string; email: string } | { stage: "member"; name: string; email: string; registrationId: string; applicationId: string };

export async function currentRegistration(): Promise<Registration | null> {
  const id = verifySession((await cookies()).get(PARTNER_COOKIE)?.value);
  if (!id) return null;
  const db = adminDb();
  if (!db) return null;
  const { data } = await db.from("partner_registrations").select("id, full_name, email, phone, email_verified_at, completed_at, vendor_application_id").eq("id", id).maybeSingle();
  return (data as Registration | null) ?? null;
}

export async function visitorState(): Promise<VisitorState> {
  const r = await currentRegistration();
  if (!r || !r.email_verified_at) return { stage: "visitor" };
  if (!r.completed_at || !r.vendor_application_id) return { stage: "verified", name: r.full_name, email: r.email };
  return { stage: "member", name: r.full_name, email: r.email, registrationId: r.id, applicationId: r.vendor_application_id };
}

export function sessionCookie(registrationId: string) {
  return { name: PARTNER_COOKIE, value: signSession(registrationId), httpOnly: true, secure: true, sameSite: "lax" as const, path: "/", maxAge: PARTNER_MAX_AGE };
}
