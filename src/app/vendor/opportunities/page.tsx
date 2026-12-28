import { createClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import RoleCard, { type PartnerRole } from "./role-card";

// Roles StaffAnchor has opened to recruitment partners. A partner sees only the roles they are allowed to see, never the
// client's name, and applies with their profile and why they are the right fit.
export default async function OpportunitiesPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data, error } = await supabase.rpc("get_partner_open_roles");
  const roles = (error ? [] : data ?? []) as PartnerRole[];

  const { data: mine } = user
    ? await supabase.from("partner_role_applications").select("id, mandate_id").eq("partner_id", user.id)
    : { data: [] as { id: string; mandate_id: string }[] };
  const appByMandate = new Map((mine ?? []).map((a) => [a.mandate_id, a.id]));

  // Their LinkedIn link from when they applied to join the network, so they do not type it again.
  let defaultProfileUrl = "";
  const svcKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const svcUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (user?.email && svcKey && svcUrl) {
    const svc = createServiceClient(svcUrl, svcKey, { auth: { persistSession: false } });
    const { data: app } = await svc.from("vendor_applications").select("linkedin_url").ilike("email", user.email).order("created_at", { ascending: false }).limit(1).maybeSingle();
    defaultProfileUrl = app?.linkedin_url ?? "";
  }

  const open = roles.filter((r) => r.my_status === null || r.my_status === "withdrawn");
  const rest = roles.filter((r) => !(r.my_status === null || r.my_status === "withdrawn"));

  return (
    <div className="mx-auto max-w-[1100px] px-5 py-6">
      <h1 className="text-[20px] font-semibold text-slate-900">Open Roles</h1>
      <p className="mb-5 mt-0.5 text-[14px] text-slate-500">
        Roles open to recruitment partners. Apply with your profile and why you are the right fit. Once StaffAnchor approves you, the role moves to My Mandates and you can submit candidates.
      </p>

      {error && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-[14px] text-red-700">Couldn&apos;t load the roles. Try again in a moment.</div>}

      {roles.length === 0 && !error ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white py-16 text-center">
          <p className="text-[14px] text-slate-500">No roles are open to partners right now. New ones show up here, and we email you when they do.</p>
        </div>
      ) : (
        <div className="space-y-8">
          {open.length > 0 && (
            <section>
              <h2 className="mb-3 text-[14px] font-semibold uppercase tracking-wide text-slate-500">Open to apply · {open.length}</h2>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {open.map((r) => <RoleCard key={r.mandate_id} role={r} defaultProfileUrl={defaultProfileUrl} applicationId={appByMandate.get(r.mandate_id) ?? null} />)}
              </div>
            </section>
          )}
          {rest.length > 0 && (
            <section>
              <h2 className="mb-3 text-[14px] font-semibold uppercase tracking-wide text-slate-500">Your applications · {rest.length}</h2>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {rest.map((r) => <RoleCard key={r.mandate_id} role={r} defaultProfileUrl={defaultProfileUrl} applicationId={appByMandate.get(r.mandate_id) ?? null} />)}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
