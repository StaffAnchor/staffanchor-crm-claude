"use client";

import { useState } from "react";
import { cityOptions, fixedCtcOptions, noticePeriodOptions, relocationOptions, workModeOptions } from "@/lib/candidate-options";

// What the database still wants before a person can be shared, shown as small fields right under the must-have ticks, so the
// whole call can be done on one screen. Only what is missing appears: everything already on the profile stays out of sight.
// Saving records the call exactly as the Call & details form does (same endpoint), so the "call confirmed" check is met too.
type Kind = "pay" | "notice" | "reloc" | "mode" | "years" | "text" | "city";
type Def = { blocker: string; key: string; label: string; kind: Kind; ph?: string };

const DEFS: Def[] = [
  { blocker: "Current fixed CTC", key: "current_fixed_ctc", label: "Current pay", kind: "pay" },
  { blocker: "Expected fixed CTC", key: "expected_fixed_ctc", label: "Expected pay", kind: "pay" },
  { blocker: "Notice period", key: "notice_period", label: "Notice period", kind: "notice" },
  { blocker: "Open to relocation", key: "open_to_relocation", label: "Relocation", kind: "reloc" },
  { blocker: "Work mode", key: "work_mode", label: "Work mode", kind: "mode" },
  { blocker: "Total experience", key: "total_experience_years", label: "Experience (years)", kind: "years", ph: "e.g. 6.5" },
  { blocker: "Current job title", key: "current_job_title", label: "Job title", kind: "text", ph: "Title" },
  { blocker: "Current employer", key: "current_employer", label: "Company", kind: "text", ph: "Company" },
  { blocker: "Current city", key: "current_location", label: "City", kind: "city", ph: "Type or pick" },
];
// Needed too, but they are not a quick tap (a file, a product world), so they stay in Call & details.
const OTHER_WORDS: Record<string, string> = { Resume: "the CV", "What they sell / domain": "what they sell" };
const MAX_SHOWN = 4;
const MIN_NOTE = 30;
const isCall = (b: string) => b.startsWith("A call confirming") || b.startsWith("Recruiter confirmation");

const field = "h-8 w-full rounded-lg border border-amber-300 bg-white px-2 text-[13px] dark:border-amber-700 dark:bg-slate-900";

export default function StillNeeded({
  candidateId,
  mandateId,
  blockers,
  aiFilled = [],
  note,
  onNote,
  savedNote = null,
  onCallSaved,
  onSaved,
  onOpenDetails,
}: {
  candidateId: string;
  mandateId: string;
  blockers: string[];
  aiFilled?: string[];
  /** The one note for this call, shared with the Call & details tab. */
  note: string;
  onNote: (v: string) => void;
  /** The note of a call already saved today: more answers are added to that call with no new note. */
  savedNote?: string | null;
  onCallSaved: (note: string) => void;
  onSaved: (saved: Record<string, string | number>) => void | Promise<void>;
  onOpenDetails: () => void;
}) {
  const [vals, setVals] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const missing = DEFS.filter((d) => blockers.includes(d.blocker));
  const shown = missing.slice(0, MAX_SHOWN);
  const more = missing.length - shown.length;
  const callNeeded = blockers.some(isCall);
  const filledWords = aiFilled.map((k) => DEFS.find((d) => d.key === k)?.label ?? k.replace(/_/g, " ")).map((w) => w.toLowerCase());
  const other = blockers.filter((b) => OTHER_WORDS[b]).map((b) => OTHER_WORDS[b]);
  if (!missing.length && !callNeeded && !other.length) return null;
  const canSave = shown.length > 0 || callNeeded;

  async function save() {
    setError(null);
    if (!savedNote && note.trim().length < MIN_NOTE) return setError("Add a few words about what you discussed, a short sentence is enough. It is remembered for next time.");
    setBusy(true);
    const fields: Record<string, string> = {};
    for (const d of shown) if (vals[d.key]?.trim()) fields[d.key] = vals[d.key].trim();
    try {
      const res = await fetch("/api/calls/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(savedNote ? { candidateId, mandateId, outcome: "reached", sameCall: true, fields, ratings: {}, segment: {} } : { candidateId, mandateId, outcome: "reached", fields, note: note.trim(), ratings: {}, segment: {} }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) return setError(d.error ?? "That did not save. Try again.");
      const saved: Record<string, string | number> = {};
      for (const [k, v] of Object.entries(fields)) saved[k] = ["current_fixed_ctc", "expected_fixed_ctc", "total_experience_years"].includes(k) ? Number(v) : v;
      if (!savedNote) {
        onCallSaved(note.trim());
        onNote("");
      }
      setVals({});
      await onSaved(saved);
    } catch {
      setError("The connection dropped. Check, then try again.");
    } finally {
      setBusy(false);
    }
  }

  const set = (key: string, v: string) => setVals((p) => ({ ...p, [key]: v }));
  const input = (d: Def) => {
    const v = vals[d.key] ?? "";
    if (d.kind === "pay")
      return (
        <select value={v} onChange={(e) => set(d.key, e.target.value)} className={field} aria-label={d.label}>
          <option value="">Select</option>
          {fixedCtcOptions.map((o) => <option key={o.value} value={String(o.value)}>{o.label}</option>)}
        </select>
      );
    if (d.kind === "notice" || d.kind === "reloc" || d.kind === "mode") {
      const opts = d.kind === "notice" ? noticePeriodOptions : d.kind === "reloc" ? relocationOptions : workModeOptions;
      return (
        <select value={v} onChange={(e) => set(d.key, e.target.value)} className={field} aria-label={d.label}>
          <option value="">Select</option>
          {opts.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      );
    }
    if (d.kind === "years") return <input type="number" inputMode="decimal" min="0" max="50" step="0.5" value={v} onChange={(e) => set(d.key, e.target.value)} placeholder={d.ph} className={field} aria-label={d.label} />;
    if (d.kind === "city")
      return (
        <>
          <input list={`still-city-${candidateId}`} value={v} onChange={(e) => set(d.key, e.target.value)} placeholder={d.ph} className={field} aria-label={d.label} />
          <datalist id={`still-city-${candidateId}`}>{cityOptions.map((c) => <option key={c} value={c} />)}</datalist>
        </>
      );
    return <input value={v} onChange={(e) => set(d.key, e.target.value)} placeholder={d.ph} className={field} aria-label={d.label} />;
  };

  return (
    <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
      {filledWords.length > 0 && (
        <p className="mb-2 rounded-lg bg-teal-50 px-3 py-2 text-[13px] text-teal-900 dark:bg-teal-950/30 dark:text-teal-100">
          The AI call filled in {filledWords.join(", ")}. Check them while you speak, then save the call to confirm.
        </p>
      )}
      {shown.length > 0 && (
        <>
          <p className="text-[13px] font-medium text-slate-600 dark:text-slate-300">Still needed to share</p>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {shown.map((d) => (
              <label key={d.key} className="block">
                <span className="mb-1 block text-[12px] text-slate-500">{d.label}</span>
                {input(d)}
              </label>
            ))}
          </div>
        </>
      )}
      {(more > 0 || other.length > 0) && (
        <p className="mt-2 text-[13px] text-slate-500">
          {other.length > 0 && <>Also needs {other.join(" and ")}{more > 0 ? ", plus " : ". "}</>}
          {more > 0 && <>{more} more {more === 1 ? "detail" : "details"}. </>}
          <button type="button" onClick={onOpenDetails} className="font-medium text-teal-700 hover:underline dark:text-teal-300">Open Call &amp; details →</button>
        </p>
      )}
      {canSave && (
        <div className="mt-3 space-y-2">
          {savedNote ? (
            <p className="rounded-lg bg-teal-50/60 px-2.5 py-1.5 text-[13px] text-slate-700 dark:bg-teal-950/20 dark:text-slate-200">
              <span className="font-semibold text-teal-900 dark:text-teal-200">Call saved today.</span> Your note: {savedNote}
            </p>
          ) : (
            <textarea
              value={note}
              onChange={(e) => onNote(e.target.value)}
              rows={2}
              placeholder="What did you discuss? A few words, e.g. wants a team lead role, 30 days notice, fine with Noida"
              aria-label="What you discussed"
              className="w-full rounded-lg border border-slate-200 bg-transparent px-2.5 py-1.5 text-[13px] dark:border-slate-700"
            />
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => void save()} disabled={busy} className="inline-flex h-8 items-center rounded-full bg-teal-600 px-4 text-[13px] font-semibold text-white hover:bg-teal-700 disabled:opacity-60">
              {busy ? "Saving…" : savedNote ? "Save these answers" : "Save call"}
            </button>
            <span className="text-[12px] text-slate-500">{savedNote ? "Adds these answers to the call you saved." : "Saves these answers and marks the call done."}</span>
          </div>
          {error && <p className="text-[13px] text-rose-600" role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
