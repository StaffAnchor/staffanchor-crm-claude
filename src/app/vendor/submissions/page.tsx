import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { formatDateTimeIST } from "@/lib/format-datetime";
import { friendlyVendorError } from "@/lib/friendly-error";

const STAGE_LABELS: Record<string, { label: string; tint: string }> = {
  sourced: { label: "Sourced", tint: "bg-slate-100 text-slate-600" },
  screened: { label: "Screened", tint: "bg-sky-50 text-sky-700" },
  shortlisted: { label: "Shortlisted", tint: "bg-indigo-50 text-indigo-700" },
  submitted: { label: "Submitted to client", tint: "bg-indigo-50 text-indigo-700" },
  client_interview: { label: "Client interview", tint: "bg-amber-50 text-amber-700" },
  offer: { label: "Offer", tint: "bg-emerald-50 text-emerald-700" },
  placed: { label: "Placed", tint: "bg-emerald-100 text-emerald-800" },
  rejected: { label: "Not moving forward", tint: "bg-rose-50 text-rose-700" },
};

type VendorSubmission = {
  cml_id: string;
  candidate_id: string;
  candidate_name: string;
  mandate_id: string;
  role_title: string;
  client_display: string;
  stage: string;
  confirmed_interview_at: string | null;
  submitted_at: string;
  rejection_reason: string | null;
  vendor_update_note: string | null;
  vendor_update_note_at: string | null;
};

export default async function VendorSubmissionsPage() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_my_vendor_submissions");
  const submissions: VendorSubmission[] = (error ? [] : data ?? []) as VendorSubmission[];
  // Candidates sent in that are being checked, were already submitted for the role, or were not taken forward.
  const { data: attemptData } = await supabase.rpc("partner_my_attempts");
  const attempts = (attemptData ?? []) as { id: string; code: string; candidate_name: string; mandate_id: string; role_title: string; status: string; note: string | null; created_at: string }[];

  return (
    <div className="max-w-[1100px] mx-auto px-5 py-6">
      <h1 className="text-[20px] font-semibold text-slate-900">My Submissions</h1>
      <p className="text-[14px] text-slate-500 mt-0.5 mb-5">
        {submissions.length === 0
          ? "You haven't submitted any candidates yet."
          : `${submissions.length} candidate${submissions.length === 1 ? "" : "s"} submitted by you, across all your mandates`}
      </p>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-[14px] text-red-700">
          {friendlyVendorError(error.message, "submissions-list")}
        </div>
      )}

      {attempts.length > 0 && (
        <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50/50 overflow-hidden">
          <p className="px-4 py-2.5 text-[13px] font-semibold text-amber-800 border-b border-amber-100">Not on a role yet ({attempts.length})</p>
          {attempts.map((a) => (
            <div key={a.id} className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-amber-100 last:border-b-0">
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-slate-900 truncate">{a.candidate_name} <span className="text-[12px] font-normal text-slate-400">{a.code}</span></p>
                <p className="text-[13px] text-slate-500 truncate">{a.role_title}</p>
                {a.note && <p className="text-[12px] text-slate-600">Note from StaffAnchor: {a.note}</p>}
              </div>
              <span className={`shrink-0 text-[12px] font-semibold rounded-full px-2.5 py-1 ${a.status === "Under review" ? "bg-amber-100 text-amber-800" : a.status === "Already submitted" ? "bg-slate-100 text-slate-600" : "bg-rose-50 text-rose-700"}`}>{a.status}</span>
            </div>
          ))}
        </div>
      )}

      {submissions.length === 0 && !error ? (
        <div className="rounded-2xl border border-slate-200 bg-white py-16 flex flex-col items-center justify-center text-center">
          <p className="text-[14px] text-slate-500">
            Head to a mandate under My Mandates to submit your first candidate.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          {submissions.map((s) => {
            const stageMeta = STAGE_LABELS[s.stage] ?? { label: s.stage, tint: "bg-slate-100 text-slate-600" };
            return (
              <div
                key={s.cml_id}
                className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-100 last:border-b-0"
              >
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-slate-900 truncate">{s.candidate_name}</p>
                  <Link
                    href={`/vendor/mandates/${s.mandate_id}`}
                    className="text-[13px] text-slate-500 hover:text-teal-600 truncate block"
                  >
                    {s.role_title} · {s.client_display}
                  </Link>
                </div>
                <div className="shrink-0 flex flex-col items-end gap-1">
                  <span className={`text-[12px] font-semibold rounded-full px-2.5 py-1 ${stageMeta.tint}`}>
                    {stageMeta.label}
                  </span>
                  {/* Interview time was fetched but never shown to vendors (gap
                      identified in the July 2026 audit) -- a vendor had no way to
                      know when their candidate's client interview was scheduled. */}
                  {s.stage === "client_interview" && s.confirmed_interview_at && (
                    <span className="text-[12px] text-slate-500">{formatDateTimeIST(s.confirmed_interview_at)}</span>
                  )}
                  {/* Previously invisible to vendors -- they'd see "not moving
                      forward" with no way to learn what to submit
                      differently next time for this client. */}
                  {s.stage === "rejected" && s.rejection_reason && (
                    <span className="text-[12px] text-rose-600 max-w-[220px] text-right">{s.rejection_reason}</span>
                  )}
                  {s.vendor_update_note && (
                    <span className="text-[12px] text-amber-700 bg-amber-50 rounded-lg px-2 py-1 max-w-[220px] text-right">
                      Note from StaffAnchor: {s.vendor_update_note}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
