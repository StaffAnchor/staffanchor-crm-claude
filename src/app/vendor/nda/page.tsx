import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import NdaCard, { type NdaRow } from "./nda-card";
import type { SavedSignature, SigningPrefill } from "@/components/signing-fields";

// The NDAs a partner has to sign, and the ones already signed. A client's name is shown only after the right NDAs are signed.
export default async function PartnerNdaPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const [{ data }, { data: pre }, { data: sig }] = await Promise.all([supabase.rpc("partner_my_ndas"), supabase.rpc("partner_nda_prefill"), supabase.rpc("partner_my_signature")]);
  const rows = (data ?? []) as NdaRow[];
  const prefill = { name: "", company: "", address: "", place: "", ...(pre ?? {}) } as SigningPrefill;
  const saved = (sig ?? null) as SavedSignature;
  const todo = rows.filter((r) => !r.signed);
  const done = rows.filter((r) => r.signed);

  return (
    <main className="mx-auto max-w-[800px] px-3 py-6 md:px-5">
      <h1 className="text-xl font-semibold tracking-tight text-slate-900">Confidentiality (NDA)</h1>
      <p className="mt-1 text-[14px] text-slate-500">
        Some clients ask us to keep their name private. Once you have signed the NDA, StaffAnchor can show you the client&apos;s name for the roles you work on. You get a signed copy to keep, and we keep one too.
      </p>

      <section className="mt-6">
        <h2 className="mb-2 text-[15px] font-semibold text-slate-900">To sign ({todo.length})</h2>
        <div className="space-y-3">
          {todo.map((r) => <NdaCard key={r.id} row={r} prefill={prefill} saved={saved} />)}
          {todo.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-8 text-center text-[14px] text-slate-500">Nothing to sign right now.</p>}
        </div>
      </section>

      {done.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-[15px] font-semibold text-slate-900">Signed ({done.length})</h2>
          <div className="space-y-3">{done.map((r) => <NdaCard key={r.id} row={r} prefill={prefill} saved={saved} />)}</div>
        </section>
      )}
    </main>
  );
}
