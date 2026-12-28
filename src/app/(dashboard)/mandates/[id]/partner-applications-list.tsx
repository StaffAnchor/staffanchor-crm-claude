"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ExternalLink, Loader2, X } from "lucide-react";
import type { PartnerApplicationRow } from "@/lib/partner-network";

const when = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

function profileFacts(a: PartnerApplicationRow): string[] {
  return [
    a.total_experience_years != null ? `${a.total_experience_years} yrs in recruitment` : null,
    a.b2b_sales_hiring_experience_years != null ? `${a.b2b_sales_hiring_experience_years} yrs hiring B2B sales` : null,
    a.roles_hired_for?.length ? `Hired for: ${a.roles_hired_for.slice(0, 4).join(", ")}` : null,
    a.industries_hired_for?.length ? `Industries: ${a.industries_hired_for.slice(0, 4).join(", ")}` : null,
    a.linkedin_connections_band ? `LinkedIn: ${a.linkedin_connections_band} connections` : null,
    a.current_location,
    a.expected_hours_per_week ? `${a.expected_hours_per_week} a week` : null,
  ].filter(Boolean) as string[];
}

// Partners asking to work on a role: what they say, who they are, and a one-tap approve or decline.
export default function PartnerApplicationsList({ rows, showRole = false, empty = "No applications waiting." }: { rows: PartnerApplicationRow[]; showRole?: boolean; empty?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  async function decide(id: string, approve: boolean) {
    setBusy(id + (approve ? "a" : "d"));
    setError(null);
    try {
      const res = await fetch(`/api/partner-applications/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approve, note: notes[id] ?? "" }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "Couldn't save the decision.");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the decision.");
    } finally {
      setBusy(null);
    }
  }

  if (rows.length === 0) return <p className="py-3 text-[14px] text-slate-500">{empty}</p>;
  return (
    <ul className="space-y-3">
      {rows.map((a) => {
        const facts = profileFacts(a);
        const link = a.profile_url || a.linkedin_url;
        const pending = a.status === "applied";
        return (
          <li key={a.id} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
                {a.partner_name ?? a.partner_email}
                {a.agency_name && <span className="font-normal text-slate-500"> · {a.agency_name}</span>}
              </p>
              <span className="text-xs text-slate-500">
                {showRole && <span className="font-medium text-slate-700 dark:text-slate-200">{a.role_title} · </span>}
                applied {when(a.created_at)}
                {!pending && <span className={`ml-2 rounded-full px-2 py-0.5 font-medium ${a.status === "approved" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{a.status === "approved" ? "Approved" : a.status === "rejected" ? "Declined" : "Withdrawn"}</span>}
              </span>
            </div>
            {facts.length > 0 && <p className="mt-1 text-[13px] text-slate-500">{facts.join(" · ")}</p>}
            <p className="mt-2 whitespace-pre-wrap text-[14px] leading-relaxed text-slate-800 dark:text-slate-200">{a.pitch}</p>
            {a.can_bring && <p className="mt-2 text-[13px] text-slate-600 dark:text-slate-300"><span className="font-medium">Can bring: </span>{a.can_bring}</p>}
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
              {link && /^https?:\/\//i.test(link) && (
                <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-teal-700 hover:underline dark:text-teal-300">
                  Their profile <ExternalLink className="h-3 w-3" />
                </a>
              )}
              {a.partner_email && <span className="text-slate-500">{a.partner_email}</span>}
            </div>
            {pending && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input
                  value={notes[a.id] ?? ""}
                  onChange={(e) => setNotes((n) => ({ ...n, [a.id]: e.target.value }))}
                  placeholder="Note to them (optional)"
                  maxLength={500}
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[14px] dark:border-slate-700 dark:bg-slate-950"
                />
                <button type="button" disabled={busy !== null} onClick={() => decide(a.id, true)} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-1.5 text-[14px] font-semibold text-white hover:bg-teal-700 disabled:opacity-50">
                  {busy === a.id + "a" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Approve
                </button>
                <button type="button" disabled={busy !== null} onClick={() => decide(a.id, false)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-1.5 text-[14px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200">
                  {busy === a.id + "d" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />} Decline
                </button>
              </div>
            )}
            {a.decision_note && !pending && <p className="mt-2 text-[13px] text-slate-500">Your note: {a.decision_note}</p>}
          </li>
        );
      })}
      {error && <li className="text-[13px] text-red-600">{error}</li>}
    </ul>
  );
}
