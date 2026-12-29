"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { FileUp, MessageCircle, Phone, Layers, ClipboardList } from "lucide-react";
import { VoiceChip } from "@/components/voice-chip";
import PaidCallBadge from "@/components/paid-call-badge";
import { type RowClaims } from "@/components/claims/claim-chips";
import ContactGuard, { noteIntent, okToContact } from "@/components/claims/contact-guard";
import type { PaidCall } from "@/lib/paid-calls";
import { sourceChannelLabel } from "@/lib/candidate-source-label";
import CandidatePanel, { type PanelFocus } from "./candidate-panel";
import QuickNote from "./quick-note";
import { startCall } from "@/lib/calls";
import LazyCvPreview from "../mandates/[id]/lazy-cv-preview";
import type { CandidateRow, MandateLink, OpenMandate, SourceJob } from "./candidates-table";

// The compact People list: who they are, whether they fit, where they came from, and one next step.
// Keys: j / k move, Enter opens, x selects, w opens WhatsApp, / goes to search, Esc closes the panel.

export type LastCall = { at: string; outcome: string | null };

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });
const lakh = (n: number | null | undefined) => (n && Number(n) > 0 ? `₹${Number(Number(n).toFixed(1))}L` : null);
const OUTCOME: Record<string, string> = { reached: "spoke", no_answer: "no answer", call_later: "call later", not_interested: "not interested", wrong_number: "wrong number" };

const FIT: Record<string, { label: string; cls: string }> = {
  "Strong Fit": { label: "Strong fit", cls: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100" },
  "Fit with Reservations": { label: "Fit, with gaps", cls: "bg-teal-50 text-teal-800 dark:bg-teal-950/40 dark:text-teal-200" },
  "Needs a call": { label: "Needs a call", cls: "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200" },
  "Not a Fit": { label: "Not a fit", cls: "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200" },
};

// The verdict to show on a row: the job they applied for, otherwise any role they are on that has been read.
function fitLink(links: MandateLink[], appliedTo?: string): MandateLink | undefined {
  const read = links.filter((l) => l.fit && FIT[l.fit]);
  return read.find((l) => l.mandate_id === appliedTo) ?? read.find((l) => l.applied) ?? read[0];
}

export function waHref(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length < 10) return null;
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}`;
}

function nextStep(c: CandidateRow & { resume_file_url?: string | null }, paid: PaidCall | undefined, lastCall: LastCall | undefined): { label: string; focus: PanelFocus; Icon: typeof Phone; strong: boolean } {
  if (paid && paid.state !== "called") return { label: "Call now", focus: "call", Icon: Phone, strong: true };
  if (!c.resume_file_url) return { label: "Ask for CV", focus: "ask", Icon: FileUp, strong: false };
  if (!c.current_fixed_ctc) return { label: "Ask details", focus: "ask", Icon: ClipboardList, strong: false };
  if (lastCall && (c.role_fit?.suggested_count ?? 0) > 0) return { label: "Add to role", focus: "role", Icon: Layers, strong: false };
  return { label: "Call", focus: "call", Icon: Phone, strong: false };
}

export default function CandidateList({
  candidates,
  selected,
  onToggle,
  onToggleAll,
  fromQS,
  openMandates,
  mandateLinksByCandidate,
  sourceJobByCandidate,
  paidCalls,
  claimsByCandidate,
  voiceIds,
  poolLabels,
  lastCalls,
  callWhy,
}: {
  candidates: CandidateRow[];
  selected: Set<string>;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
  fromQS: string;
  openMandates: OpenMandate[];
  mandateLinksByCandidate: Record<string, MandateLink[]>;
  sourceJobByCandidate: Record<string, SourceJob>;
  paidCalls: Record<string, PaidCall>;
  claimsByCandidate: Record<string, RowClaims>;
  voiceIds: string[];
  poolLabels: Record<string, string>;
  lastCalls: Record<string, LastCall>;
  callWhy: Record<string, string>;
}) {
  const [open, setOpen] = useState<{ id: string; focus: PanelFocus } | null>(null);
  const [cursor, setCursor] = useState(-1);
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const rows = useRef<(HTMLDivElement | null)[]>([]);
  const close = useCallback(() => setOpen(null), []);
  const profileHref = (id: string) => (fromQS ? `/candidates/${id}?from=${encodeURIComponent(fromQS)}` : `/candidates/${id}`);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || open) return;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      if (e.key === "/") {
        e.preventDefault();
        document.querySelector<HTMLInputElement>('input[name="q"]')?.focus();
        return;
      }
      if (e.key === "j" || e.key === "k") {
        e.preventDefault();
        const next = Math.min(candidates.length - 1, Math.max(0, cursor + (e.key === "j" ? 1 : -1)));
        setCursor(next);
        rows.current[next]?.scrollIntoView({ block: "nearest" });
        return;
      }
      const c = candidates[cursor];
      if (!c) return;
      if (e.key === "Enter" && t?.tagName !== "BUTTON" && t?.tagName !== "A") {
        e.preventDefault();
        setOpen({ id: c.id, focus: "overview" });
      } else if (e.key === "x") {
        onToggle(c.id);
      } else if (e.key === "c") {
        e.preventDefault();
        void startCall({ candidateId: c.id, phone: c.phone, source: "people_list" });
      } else if (e.key === "n") {
        e.preventDefault();
        setNoteFor(c.id);
      } else if (e.key === "w") {
        const href = waHref(c.phone);
        if (href && okToContact(c.full_name, claimsByCandidate[c.id]?.claims)) {
          void noteIntent(c.id);
          window.open(href, "_blank", "noopener");
        }
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [candidates, cursor, open, onToggle, claimsByCandidate]);

  // What the row no longer shows: where they came from, pay and ratio, the last call, and role count.
  const detailsFor = (c: CandidateRow): string[] => {
    const job = c.created_by === "quick_apply" ? sourceJobByCandidate[c.id] : undefined;
    const last = lastCalls[c.id];
    const links = mandateLinksByCandidate[c.id] ?? [];
    const fits = c.role_fit?.suggested_count ?? 0;
    const ratio = c.current_fixed_ctc && Number(c.current_fixed_ctc) > 0 && Number(c.total_experience_years) >= 1 ? Number(c.current_fixed_ctc) / Number(c.total_experience_years) : null;
    const pay = [lakh(c.current_fixed_ctc) ?? "not given", lakh(c.expected_fixed_ctc) ? `to ${lakh(c.expected_fixed_ctc)}` : null].filter(Boolean).join(" ");
    return [
      job ? `Applied: ${job.role_title} at ${job.client_name}, ${day(c.created_at)} ${time(c.created_at)}` : `${c.created_by ? sourceChannelLabel(c.created_by, null) : "Source unknown"}, added ${day(c.created_at)} ${time(c.created_at)}`,
      ratio !== null ? `Pay ${pay} · ratio ${ratio.toFixed(1)}${ratio >= 1.5 ? " (meets the top-tier bar)" : ""}` : `Pay ${pay}`,
      last ? `Last call ${day(last.at)}${last.outcome ? `, ${OUTCOME[last.outcome] ?? last.outcome}` : ""}` : "Not called yet",
      links.length ? `On ${links.length} role${links.length > 1 ? "s" : ""}` : fits ? `Fits ${fits} open role${fits > 1 ? "s" : ""}` : "Not on any role",
    ];
  };

  const current = open ? candidates.find((c) => c.id === open.id) : undefined;

  return (
    <div>
      <div className="flex items-center gap-3 border-b border-slate-200/80 px-4 py-2 text-[13px] text-slate-500 dark:border-slate-800">
        <input type="checkbox" aria-label="Select all on this page" checked={selected.size > 0 && selected.size === candidates.length} onChange={onToggleAll} className="rounded accent-teal-600" />
        <span className="flex-1">Select all on this page</span>
        <span className="hidden md:inline">Keys: j / k move · Enter open · x select · c call · n note · w WhatsApp · / search</span>
      </div>
      <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
        {candidates.map((c, i) => {
          const paid = paidCalls[c.id];
          const last = lastCalls[c.id];
          const job = c.created_by === "quick_apply" ? sourceJobByCandidate[c.id] : undefined;
          const ratio = c.current_fixed_ctc && Number(c.current_fixed_ctc) > 0 && Number(c.total_experience_years) >= 1 ? Number(c.current_fixed_ctc) / Number(c.total_experience_years) : null;
          const step = nextStep(c, paid, last);
          const wa = waHref(c.phone);
          const links = mandateLinksByCandidate[c.id] ?? [];
          const verdict = fitLink(links, job?.mandate_id);
          const pay = [lakh(c.current_fixed_ctc) ?? "Pay not given", lakh(c.expected_fixed_ctc) ? `→ ${lakh(c.expected_fixed_ctc)}` : null].filter(Boolean).join(" ");
          const initial = (c.full_name || "?").trim().charAt(0).toUpperCase();
          const isSel = selected.has(c.id);
          const claimRow = claimsByCandidate[c.id];
          const firstClaim = claimRow?.claims[0];
          // One quiet note at the right of the third line: the most urgent thing about this person.
          const slot: { text: string; cls: string; title?: string } | null = claimRow?.unreachable
            ? { text: claimRow.unreachable.wrongNumber ? "Wrong number" : `No answer after ${claimRow.unreachable.tries} tries`, cls: "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-200" }
            : firstClaim
              ? { text: `Claimed by ${firstClaim.mine ? "you" : firstClaim.byName}${claimRow.claims.length > 1 ? ` +${claimRow.claims.length - 1}` : ""}`, cls: firstClaim.mine ? "bg-teal-50 text-teal-800 dark:bg-teal-950/40 dark:text-teal-200" : "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200", title: `Claimed for ${firstClaim.role} by ${firstClaim.byName}` }
              : callWhy[c.id]
                ? { text: callWhy[c.id], cls: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200", title: callWhy[c.id] }
                : poolLabels[c.id]
                  ? { text: poolLabels[c.id], cls: "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200" }
                  : !c.resume_file_url
                    ? { text: "No CV", cls: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" }
                    : null;
          return (
            <ContactGuard key={c.id} className="block" candidateId={c.id} name={c.full_name} claims={claimsByCandidate[c.id]?.claims}>
            <div
              ref={(el) => {
                rows.current[i] = el;
              }}
              onClick={(e) => {
                if ((e.target as HTMLElement).closest("a,button,input,textarea")) return;
                setCursor(i);
                setOpen({ id: c.id, focus: "overview" });
              }}
              className={`group relative flex cursor-pointer gap-3 px-4 py-3 ${isSel ? "bg-teal-50/70 dark:bg-teal-950/30" : "hover:bg-slate-50/80 dark:hover:bg-slate-800/50"} ${cursor === i ? "ring-2 ring-inset ring-teal-500/50" : ""}`}
            >
              <div className="relative h-10 w-10 shrink-0">
                <span className={`flex h-10 w-10 items-center justify-center rounded-full bg-teal-50 text-[16px] font-semibold text-teal-800 transition-opacity dark:bg-teal-950/50 dark:text-teal-200 ${isSel ? "opacity-0" : "group-hover:opacity-0"}`}>{initial}</span>
                <input type="checkbox" aria-label={`Select ${c.full_name}`} checked={isSel} onChange={() => onToggle(c.id)} className={`absolute inset-0 m-auto h-4 w-4 cursor-pointer rounded accent-teal-600 ${isSel || selected.size ? "" : "opacity-0 focus:opacity-100 group-hover:opacity-100"}`} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <div className="flex min-w-0 items-center gap-x-2">
                    <Link href={profileHref(c.id)} className="truncate text-[17px] font-bold leading-snug text-slate-900 hover:underline dark:text-slate-100">
                      {c.full_name}
                    </Link>
                    {c.total_experience_years != null && <span className="shrink-0 text-[14px] text-slate-500 dark:text-slate-400">{Number(c.total_experience_years)} yrs</span>}
                    {voiceIds.includes(c.id) && <VoiceChip />}
                    {paid && <PaidCallBadge call={paid} compact />}
                  </div>
                  <div className="ml-auto flex shrink-0 items-center gap-1.5">
                    <div className={`flex items-center gap-1.5 transition-opacity focus-within:opacity-100 group-hover:opacity-100 ${noteFor === c.id ? "opacity-100" : "opacity-0"}`}>
                      {c.phone && (
                        <button type="button" onClick={() => void startCall({ candidateId: c.id, phone: c.phone, source: "people_list" })} className="rounded-full border border-slate-200 p-1.5 text-slate-600 hover:bg-white dark:border-slate-700 dark:text-slate-300" title="Call (c). Opens your phone dialer, then asks how it went." aria-label={`Call ${c.full_name}`}>
                          <Phone className="h-4 w-4" />
                        </button>
                      )}
                      <QuickNote candidateId={c.id} name={c.full_name} open={noteFor === c.id} onOpen={() => setNoteFor(c.id)} onClose={() => setNoteFor(null)} />
                      {c.resume_file_url && <LazyCvPreview candidateId={c.id} name={c.full_name} variant="row" />}
                      {wa && (
                        <a href={wa} target="_blank" rel="noreferrer" className="rounded-full border border-slate-200 p-1.5 text-slate-600 hover:bg-white dark:border-slate-700 dark:text-slate-300" title="Opens WhatsApp. You type and send it yourself." aria-label={`WhatsApp ${c.full_name}`}>
                          <MessageCircle className="h-4 w-4" />
                        </a>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCursor(i);
                        setOpen({ id: c.id, focus: step.focus });
                      }}
                      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full px-4 py-1.5 text-[14px] font-bold ${step.strong ? "bg-amber-500 text-white hover:bg-amber-600" : "border border-slate-300 text-slate-800 hover:bg-white dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-800"}`}
                    >
                      <step.Icon className="h-3.5 w-3.5" /> {step.label}
                    </button>
                  </div>
                </div>
                <p className="mt-0.5 truncate text-[15px] text-slate-500 dark:text-slate-400">
                  {[c.current_job_title, c.current_employer, c.current_location, c.notice_period ? (c.notice_period === "Immediate" ? "Immediate" : `${c.notice_period} notice`) : null].filter(Boolean).join(" · ") || "No work details yet"}
                </p>
                <div className="mt-1 flex min-w-0 items-center gap-2 text-[14px]">
                  <span className="shrink-0 tabular-nums text-slate-800 dark:text-slate-200">{pay}</span>
                  {ratio !== null && ratio >= 1.5 && (
                    <span className="shrink-0 text-[13px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400" title="Current pay in lakhs divided by years of experience. 1.5 or more is the bar for the top tier.">
                      ratio {ratio.toFixed(1)}
                    </span>
                  )}
                  {verdict && (
                    <>
                      <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${FIT[verdict.fit as string].cls}`} title={`${verdict.role_title} at ${verdict.client_name}: ${verdict.fit}${verdict.fit_reason ? `. ${verdict.fit_reason}` : ""}`}>{FIT[verdict.fit as string].label}</span>
                      <span className="min-w-0 truncate text-slate-500 dark:text-slate-400">{[job?.mandate_id === verdict.mandate_id ? null : verdict.role_title, verdict.fit_reason].filter(Boolean).join(" · ")}</span>
                    </>
                  )}
                  {slot && <span className={`ml-auto max-w-[240px] shrink-0 truncate rounded-full px-2 text-[13px] font-medium ${slot.cls}`} title={slot.title}>{slot.text}</span>}
                </div>
                {job && (
                  <p className="mt-1 truncate text-[13px] text-slate-400 dark:text-slate-500" title={`${job.role_title} at ${job.client_name}`}>
                    Applied: {job.role_title} · {day(c.created_at)}, {time(c.created_at)}
                  </p>
                )}
              </div>
            </div>
            </ContactGuard>
          );
        })}
      </div>
      {current && open && (
        <CandidatePanel
          key={current.id}
          c={current}
          focus={open.focus}
          onClose={close}
          profileHref={profileHref(current.id)}
          openMandates={openMandates}
          links={mandateLinksByCandidate[current.id] ?? []}
          paid={paidCalls[current.id]}
          claimRow={claimsByCandidate[current.id]}
          details={detailsFor(current)}
        />
      )}
    </div>
  );
}
