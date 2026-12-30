"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { MustCheck } from "@/lib/role-checks";
import type { MandateCandidateRow } from "./candidate-row";

type Review = NonNullable<MandateCandidateRow["share_review"]>;
type Status = "met" | "partial" | "not_met";

const OPTIONS: { value: Status; label: string; on: string }[] = [
  { value: "met", label: "Yes", on: "border-emerald-600 bg-emerald-600 text-white" },
  { value: "partial", label: "Partly", on: "border-amber-500 bg-amber-500 text-white" },
  { value: "not_met", label: "No", on: "border-rose-600 bg-rose-600 text-white" },
];
const chip = (on: boolean, tone: string) => `h-7 rounded-full border px-3 text-[13px] font-medium disabled:opacity-60 ${on ? tone : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"}`;

// The same answers the call form saves, ticked one at a time while the person is on the phone. Each tap is saved at once.
// Sharing still needs every must-have answered, with a note for any gap; the database checks that.
export default function MustTicks({ linkId, checks, review, onSaved, title, summary, forceOpen = false, children }: { linkId: string; checks: MustCheck[]; review: Review | null; onSaved: (next: Review) => void; title?: string; summary?: { text: string; ok: boolean }; forceOpen?: boolean; children?: React.ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saved = (req: string) => review?.requirements?.find((r) => r.requirement === req);
  const answered = checks.filter((c) => saved(c.requirement)).length;
  const done = answered === checks.length && review?.interested === true;

  async function write(change: (now: Review) => Review) {
    setBusy(true);
    setError(null);
    const supabase = createClient();
    // Read first, so a tick never wipes what was saved from the call form a moment ago.
    const [{ data: link, error: readError }, { data: auth }] = await Promise.all([supabase.from("candidate_mandate_links").select("share_review").eq("id", linkId).single(), supabase.auth.getUser()]);
    if (readError) {
      setBusy(false);
      return setError("That did not save. Try again.");
    }
    const { data: me } = auth.user ? await supabase.from("profiles").select("full_name, email").eq("id", auth.user.id).single() : { data: null };
    const next: Review = { ...change((link?.share_review as Review | null) ?? {}), reviewed_by: auth.user?.id ?? null, reviewer_name: me?.full_name ?? me?.email ?? null, reviewed_at: new Date().toISOString() };
    const { error: writeError } = await supabase.from("candidate_mandate_links").update({ share_review: next }).eq("id", linkId);
    setBusy(false);
    if (writeError) return setError(writeError.message);
    onSaved(next);
  }

  const setMust = (requirement: string, status: Status, note: string) =>
    write((now) => ({ ...now, requirements: [...(now.requirements ?? []).filter((r) => r.requirement !== requirement), { requirement, kind: "must", status, note }] }));

  return (
    <details open={!done || forceOpen} className="border-t border-slate-100 pt-4 dark:border-slate-800">
      <summary className="flex cursor-pointer list-none flex-wrap items-baseline justify-between gap-2 [&::-webkit-details-marker]:hidden">
        <span className="text-[14px] font-semibold text-slate-900 dark:text-slate-100">{title ?? "Tick on the call"}</span>
        <span className={`text-[13px] ${(summary ? summary.ok : done) ? "font-medium text-emerald-700 dark:text-emerald-400" : "text-slate-500"}`}>{summary ? summary.text : done ? "All answered" : `${answered} of ${checks.length} must-haves answered`}</span>
      </summary>
      <ul className="mt-2.5 space-y-3">
        <li className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 text-[14px] text-slate-800 dark:text-slate-200">Interested in this role?</span>
          <span className="flex gap-1.5">
            {([true, false] as const).map((v) => (
              <button key={String(v)} type="button" disabled={busy} aria-pressed={review?.interested === v} onClick={() => void write((now) => ({ ...now, interested: v }))} className={chip(review?.interested === v, v ? OPTIONS[0].on : OPTIONS[2].on)}>
                {v ? "Yes" : "No"}
              </button>
            ))}
          </span>
        </li>
        {checks.map((x) => {
          const s = saved(x.requirement);
          return (
            <li key={x.requirement}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 flex-1 basis-56 text-[14px] text-slate-800 dark:text-slate-200">
                  {x.requirement}
                  {!s && x.status !== "ask" && <span className="block text-[12px] text-slate-400">{x.note}. Confirm it.</span>}
                </span>
                <span className="flex gap-1.5">
                  {OPTIONS.map((o) => (
                    <button key={o.value} type="button" disabled={busy} aria-pressed={s?.status === o.value} onClick={() => void setMust(x.requirement, o.value, s?.note ?? "")} className={chip(s?.status === o.value, o.on)}>
                      {o.label}
                    </button>
                  ))}
                </span>
              </div>
              {s && s.status !== "met" && (
                <input
                  key={`${s.status}-${s.note ?? ""}`}
                  defaultValue={s.note ?? ""}
                  onBlur={(e) => {
                    const note = e.target.value.trim();
                    if (note !== (s.note ?? "")) void setMust(x.requirement, s.status, note);
                  }}
                  placeholder="Short note for the client: what is the gap? Needed before sharing"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-transparent px-2.5 py-1.5 text-[13px] dark:border-slate-700"
                />
              )}
            </li>
          );
        })}
      </ul>
      {error && <p className="mt-2 text-[13px] text-rose-600">{error}</p>}
      {children}
    </details>
  );
}
