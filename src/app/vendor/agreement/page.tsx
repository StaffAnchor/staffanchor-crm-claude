import { createClient } from "@/lib/supabase/server";
import AgreementForm from "./agreement-form";
import type { SavedSignature, SigningPrefill } from "@/components/signing-fields";

// The partner reads the agreement StaffAnchor sent them and accepts it by typing their name.
export default async function AgreementPage() {
  const supabase = await createClient();
  const { data: agreement } = await supabase
    .from("partner_agreements")
    .select("id, title, body, commission_pct, guarantee_days, status, sent_at, accepted_name, accepted_at, signed_file_path")
    .neq("status", "withdrawn")
    .order("sent_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const [{ data: pre }, { data: sig }] = await Promise.all([supabase.rpc("partner_nda_prefill"), supabase.rpc("partner_my_signature")]);
  const prefill = { name: "", company: "", address: "", place: "", ...(pre ?? {}) } as SigningPrefill;
  const saved = (sig ?? null) as SavedSignature;

  const date = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });

  return (
    <div className="mx-auto max-w-[760px] px-5 py-6">
      <h1 className="text-[20px] font-semibold text-slate-900">Partner agreement</h1>
      {!agreement ? (
        <p className="mt-3 rounded-2xl border border-slate-200 bg-white p-6 text-[14px] text-slate-500">
          StaffAnchor has not sent you an agreement yet. When it is ready, we will email you and it will appear here.
        </p>
      ) : (
        <>
          {agreement.status === "accepted" ? (
            <p className="mt-2 rounded-lg bg-emerald-50 px-4 py-2.5 text-[14px] text-emerald-800 ring-1 ring-emerald-200">
              Signed by {agreement.accepted_name} on {agreement.accepted_at ? date(agreement.accepted_at) : ""}. Thank you.
              {agreement.signed_file_path && (
                <a href={`/api/vendor/agreement/${agreement.id}/signed?download=1`} className="ml-3 font-medium underline">Download your signed copy</a>
              )}
            </p>
          ) : (
            <p className="mt-1 text-[14px] text-slate-500">Please read it and accept at the bottom. Sent {date(agreement.sent_at)}.</p>
          )}
          <article className="mt-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="mb-3 text-[16px] font-semibold text-slate-900">{agreement.title}</h2>
            <div className="whitespace-pre-line text-[14px] leading-relaxed text-slate-700">{agreement.body}</div>
          </article>
          {agreement.status === "sent" && <AgreementForm id={agreement.id} prefill={prefill} saved={saved} />}
        </>
      )}
    </div>
  );
}
