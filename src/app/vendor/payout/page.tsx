import { createClient } from "@/lib/supabase/server";
import PayoutForm, { type PayoutView } from "./payout-form";

// Where a partner tells us how to pay their commission. Shown masked once saved; changes after verification need StaffAnchor's approval.
export default async function PayoutPage() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("partner_my_payout");
  const view = (data ?? { status: "none" }) as PayoutView;
  return (
    <div className="mx-auto max-w-[760px] px-5 py-6">
      <h1 className="text-[20px] font-semibold text-slate-900">Payout details</h1>
      <p className="mt-1 text-[14px] text-slate-500">Where we send your commission after a hire completes the guarantee period. Only StaffAnchor&apos;s admin can see the full details.</p>
      <PayoutForm view={view} />
    </div>
  );
}
