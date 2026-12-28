import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

// The exact agreement a partner was sent, with who accepted it and when. Print it to keep a copy.
export default async function AgreementCopyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (me?.role !== "admin") redirect("/candidates");

  const { data: a } = await supabase
    .from("partner_agreements")
    .select("title, body, version, commission_pct, guarantee_days, status, sent_at, accepted_name, accepted_at, accepted_ip, vendor_agencies(name, contact_email)")
    .eq("id", id)
    .maybeSingle();
  if (!a) notFound();
  const agency = (Array.isArray(a.vendor_agencies) ? a.vendor_agencies[0] : a.vendor_agencies) as { name: string; contact_email: string | null } | null;
  const date = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="mx-auto max-w-[760px] px-5 py-8">
      <p className="text-[13px] text-slate-500">{agency?.name} · version {a.version} · {a.commission_pct}% · {a.guarantee_days}-day guarantee</p>
      <h1 className="mt-1 text-[20px] font-semibold text-slate-900 dark:text-slate-100">{a.title}</h1>
      <div className="mt-4 whitespace-pre-line text-[14px] leading-relaxed text-slate-700 dark:text-slate-300">{a.body}</div>
      <div className="mt-6 rounded-lg border border-slate-200 p-4 text-[14px] dark:border-slate-700">
        <p><span className="font-medium">Sent:</span> {date(a.sent_at)}</p>
        {a.status === "accepted" ? (
          <>
            <p><span className="font-medium">Accepted by:</span> {a.accepted_name}</p>
            <p><span className="font-medium">Accepted on:</span> {a.accepted_at ? date(a.accepted_at) : ""}</p>
            {a.accepted_ip && <p><span className="font-medium">From address:</span> {a.accepted_ip}</p>}
          </>
        ) : (
          <p className="text-slate-500">{a.status === "sent" ? "Waiting for the partner to accept." : "Taken back before it was accepted."}</p>
        )}
      </div>
    </div>
  );
}
