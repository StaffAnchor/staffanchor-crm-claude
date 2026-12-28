import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import VendorNav from "./vendor-nav";

// Vendor/freelancer portal shell -- a deliberately separate, minimal
// experience from the internal (dashboard) CRM (see also the middleware
// redirect that keeps freelancers here and staff out). RLS + the vendor_*
// RPCs already restrict the underlying data to each freelancer's own
// assigned mandates and submissions, but this separate shell also means
// they never see internal-only nav (Clients, Reports, Team, etc.) that
// wouldn't apply to them anyway.
export default async function VendorLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, email, role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "freelancer") redirect("/today");

  // A slim reminder while an agreement from StaffAnchor is waiting to be accepted.
  const { data: waiting } = await supabase.from("partner_agreements").select("id").eq("status", "sent").limit(1).maybeSingle();

  // Once the agreement is accepted, nudge until payout details are on file so commission can be paid.
  const { data: accepted } = await supabase.from("partner_agreements").select("id").eq("status", "accepted").limit(1).maybeSingle();
  const { data: payout } = accepted ? await supabase.rpc("partner_my_payout") : { data: null };
  const needsPayout = !!accepted && (!payout || (payout as { status?: string }).status === "none");

  // A client's name is shown only after the NDA is signed, so remind partners while one is waiting.
  const { data: ndas } = await supabase.rpc("partner_my_ndas");
  const ndasToSign = ((ndas ?? []) as { signed: boolean }[]).filter((n) => !n.signed).length;

  return (
    <div className="min-h-screen bg-[#f8fafc]">
      <VendorNav fullName={profile?.full_name ?? null} email={profile?.email ?? user.email ?? ""} />
      {waiting && (
        <div className="bg-amber-50 px-5 py-2 text-center text-[14px] text-amber-900 ring-1 ring-inset ring-amber-200">
          StaffAnchor has sent you a partner agreement.{" "}
          <Link href="/vendor/agreement" className="font-semibold underline">Read and accept it</Link>
        </div>
      )}
      {needsPayout && (
        <div className="bg-sky-50 px-5 py-2 text-center text-[14px] text-sky-900 ring-1 ring-inset ring-sky-200">
          Add your payout details so we can pay your commission.{" "}
          <Link href="/vendor/payout" className="font-semibold underline">Add them now</Link>
        </div>
      )}
      {ndasToSign > 0 && (
        <div className="bg-violet-50 px-5 py-2 text-center text-[14px] text-violet-900 ring-1 ring-inset ring-violet-200">
          {ndasToSign === 1 ? "An NDA is waiting for your signature." : `${ndasToSign} NDAs are waiting for your signature.`}{" "}
          <Link href="/vendor/nda" className="font-semibold underline">Read and sign</Link>
        </div>
      )}
      {children}
    </div>
  );
}
