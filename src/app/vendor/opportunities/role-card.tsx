"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock, CheckCircle2, Loader2, MapPin, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { commissionFor, formatRupees, payRange, percentText } from "@/lib/partner-network";
import { experienceText } from "@/lib/public-listing";

export type PartnerRole = {
  mandate_id: string;
  title: string;
  category: string | null;
  sub_domain: string | null;
  cities: string[] | null;
  work_mode: string | null;
  experience_min: number | null;
  experience_max: number | null;
  budget_min: number | null;
  budget_max: number | null;
  company: string;
  overview: string | null;
  responsibilities: string | null;
  candidate_profile: string | null;
  commission_pct: number;
  guarantee_days: number;
  apply_deadline: string | null;
  spots_left: number | null;
  my_status: "applied" | "approved" | "rejected" | "withdrawn" | null;
  my_note: string | null;
};

const MIN_PITCH = 40;
const nice = (v: string) => {
  const t = v.replace(/_/g, " ").replace(/\bb2b\b/gi, "B2B").replace(/\bb2c\b/gi, "B2C").replace(/\bsaas\b/gi, "SaaS");
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const field = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-[14px] text-slate-800 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500";

// One role a partner can work on: what it is, what they earn, and a short form to apply with their profile and why they fit.
export default function RoleCard({ role, defaultProfileUrl, applicationId }: { role: PartnerRole; defaultProfileUrl: string; applicationId: string | null }) {
  const router = useRouter();
  const supabase = createClient();
  const [formOpen, setFormOpen] = useState(false);
  const [pitch, setPitch] = useState("");
  const [canBring, setCanBring] = useState("");
  const [profileUrl, setProfileUrl] = useState(defaultProfileUrl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lpa = role.budget_max ?? role.budget_min;
  const pay = payRange(role.budget_min, role.budget_max);
  const exp = experienceText(role.experience_min, role.experience_max);
  const place = role.cities?.length ? role.cities.join(", ") : null;
  const status = role.my_status;
  const canApply = status === null || status === "withdrawn";
  const full = role.spots_left === 0;

  async function apply() {
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.rpc("partner_apply_to_mandate", { p_mandate_id: role.mandate_id, p_pitch: pitch, p_profile_url: profileUrl, p_can_bring: canBring });
    setBusy(false);
    if (err) return setError(err.message);
    setFormOpen(false);
    router.refresh();
  }

  async function withdraw() {
    if (!applicationId) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.rpc("partner_withdraw_application", { p_id: applicationId });
    setBusy(false);
    if (err) return setError(err.message);
    router.refresh();
  }

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold text-slate-900">{role.title}</h2>
          <p className="mt-0.5 text-[14px] text-slate-500">{role.company}</p>
        </div>
        {status === "applied" && <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[12px] font-semibold text-amber-700 ring-1 ring-amber-200">Applied · waiting for review</span>}
        {status === "approved" && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[12px] font-semibold text-emerald-700 ring-1 ring-emerald-200"><CheckCircle2 className="h-3.5 w-3.5" /> Approved</span>}
        {status === "rejected" && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[12px] font-semibold text-slate-600">Not selected</span>}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-slate-500">
        {(role.sub_domain || role.category) && <span>{nice(role.sub_domain ?? role.category ?? "")}</span>}
        {place && <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" /> {place}</span>}
        {role.work_mode && <span>{nice(role.work_mode)}</span>}
        {exp && <span>{exp}</span>}
        {pay && <span>{pay}</span>}
      </div>

      {role.overview && <p className="mt-3 line-clamp-4 whitespace-pre-line text-[14px] leading-relaxed text-slate-700">{role.overview}</p>}
      {(role.responsibilities || role.candidate_profile) && (
        <details className="mt-2">
          <summary className="cursor-pointer text-[13px] font-medium text-teal-700">Full details</summary>
          <div className="mt-2 space-y-3 text-[14px] leading-relaxed text-slate-700">
            {role.responsibilities && <div><p className="font-medium text-slate-900">What they will do</p><p className="whitespace-pre-line">{role.responsibilities}</p></div>}
            {role.candidate_profile && <div><p className="font-medium text-slate-900">Who fits</p><p className="whitespace-pre-line">{role.candidate_profile}</p></div>}
          </div>
        </details>
      )}

      <div className="mt-4 rounded-xl bg-amber-50 p-3 ring-1 ring-amber-200">
        <p className="text-[14px] font-semibold text-amber-900">You earn {percentText(role.commission_pct)} of annual CTC</p>
        <p className="mt-0.5 text-[13px] text-amber-900/80">
          {lpa ? `On a ₹${lpa} LPA hire that is ${formatRupees(commissionFor(lpa, role.commission_pct))}. ` : ""}
          Paid after the candidate completes the {role.guarantee_days}-day guarantee period.
        </p>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-slate-500">
        {role.apply_deadline && <span className="inline-flex items-center gap-1"><CalendarClock className="h-3.5 w-3.5" /> Apply by {new Date(role.apply_deadline).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>}
        {role.spots_left !== null && <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" /> {role.spots_left} candidate spot{role.spots_left === 1 ? "" : "s"} left</span>}
      </div>

      {status === "approved" && <Link href="/vendor/mandates" className="mt-4 inline-block text-[14px] font-semibold text-teal-700 hover:underline">Open in My Mandates and submit candidates</Link>}
      {status === "rejected" && role.my_note && <p className="mt-3 text-[13px] text-slate-500">Note from StaffAnchor: {role.my_note}</p>}
      {status === "applied" && (
        <button type="button" onClick={withdraw} disabled={busy} className="mt-4 text-[13px] font-medium text-slate-500 hover:text-slate-800 disabled:opacity-50">
          {busy ? "Withdrawing…" : "Withdraw my application"}
        </button>
      )}

      {canApply && !formOpen && (
        <button type="button" onClick={() => setFormOpen(true)} disabled={full} className="mt-4 rounded-lg bg-teal-600 px-4 py-2 text-[14px] font-semibold text-white hover:bg-teal-700 disabled:opacity-50">
          {full ? "No spots left" : "Apply for this role"}
        </button>
      )}
      {canApply && formOpen && (
        <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
          <label className="block text-[13px] font-medium text-slate-700">
            Why are you the right partner for this role?
            <textarea value={pitch} onChange={(e) => setPitch(e.target.value)} rows={5} maxLength={2000} placeholder="Roles like this you have closed, the kind of candidates you can reach, and how fast you can send the first profiles." className={`${field} mt-1`} />
            <span className={`mt-0.5 block text-xs ${pitch.trim().length >= MIN_PITCH ? "text-slate-400" : "text-slate-500"}`}>{pitch.trim().length < MIN_PITCH ? `${MIN_PITCH - pitch.trim().length} more characters` : `${pitch.trim().length} characters`}</span>
          </label>
          <label className="block text-[13px] font-medium text-slate-700">
            Your profile link (LinkedIn or your agency page)
            <input value={profileUrl} onChange={(e) => setProfileUrl(e.target.value)} maxLength={300} placeholder="https://www.linkedin.com/in/…" className={`${field} mt-1`} />
          </label>
          <label className="block text-[13px] font-medium text-slate-700">
            Who you can bring for this role (optional)
            <textarea value={canBring} onChange={(e) => setCanBring(e.target.value)} rows={2} maxLength={1000} placeholder="For example: 10 SaaS account executives in Bengaluru and Pune who I have placed before." className={`${field} mt-1`} />
          </label>
          <div className="flex items-center gap-3">
            <button type="button" onClick={apply} disabled={busy || pitch.trim().length < MIN_PITCH} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-[14px] font-semibold text-white hover:bg-teal-700 disabled:opacity-50">
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Send application
            </button>
            <button type="button" onClick={() => setFormOpen(false)} className="text-[13px] font-medium text-slate-500 hover:text-slate-800">Cancel</button>
          </div>
        </div>
      )}
      {error && <p className="mt-3 text-[13px] text-red-600">{error}</p>}
    </article>
  );
}
