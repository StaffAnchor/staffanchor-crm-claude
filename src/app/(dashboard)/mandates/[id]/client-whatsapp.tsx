"use client";

import { useState } from "react";
import { MessageCircle } from "lucide-react";
import { tidyName, tidyNotice, tidyPlace } from "@/lib/display";
import type { MandateCandidateRow } from "./candidate-row";

// The same profile summary for every client, in the order a hiring manager reads it. Built only from what is on file:
// anything unknown is left out, and there are no contact details or CV in it. Nothing is sent from here; the recruiter
// reads it, edits it and sends it themselves.

const text = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x).replace(/_/g, " ")).join(", ") : typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
const money = (v: unknown, currency: unknown) => (text(v) ? `${text(currency)} ${text(v)}`.trim() : "");

function build(l: MandateCandidateRow, role: string, take: string, me: string) {
  const c = l.candidate;
  const s = (c.segment_data ?? {}) as Record<string, unknown> & { revenue_snapshot?: { target?: unknown; target_currency?: unknown; achievement?: unknown } };
  const line = (label: string, value: string) => (value ? `• ${label}: ${value}` : "");
  const now = [c.current_job_title, c.current_employer].filter(Boolean).join(" at ");
  const target = money(s.revenue_snapshot?.target, s.revenue_snapshot?.target_currency);
  const snapshot = [
    line("Now", now),
    line("Experience", c.total_experience_years != null ? `${c.total_experience_years} years` : ""),
    line("Location", [tidyPlace(c.current_location), c.open_to_relocation === "Yes" ? "open to relocate" : ""].filter(Boolean).join(", ")),
    line("Current fixed", c.current_fixed_ctc != null ? `${c.current_fixed_ctc} LPA` : ""),
    line("Expected", c.expected_fixed_ctc != null ? `${c.expected_fixed_ctc} LPA` : ""),
    line("Notice", tidyNotice(c.notice_period) ?? ""),
  ];
  const selling = [
    line("Sells", text(s.sells_now)),
    line("Sells to", text(s.customer_segment_sold)),
    line("Typical deal", money(s.deal_size, s.deal_size_currency) || money(s.ticket, s.ticket_currency)),
    line("Quota", text(s.quota) || text(s.team_quota)),
    line("Last year", [target ? `target ${target}` : "", text(s.revenue_snapshot?.achievement) ? `achieved ${text(s.revenue_snapshot?.achievement)}` : ""].filter(Boolean).join(", ")),
  ];
  const fit = (l.share_review?.requirements ?? []).map((r) => `${r.status === "met" ? "✅" : r.status === "partial" ? "⚠️" : "❌"} ${r.requirement}${r.status !== "met" && r.note ? ` (${r.note})` : ""}`);
  const block = (title: string, lines: string[]) => (lines.some(Boolean) ? [`*${title}*`, ...lines.filter(Boolean)].join("\n") : "");
  const message = [
    `*${tidyName(c.full_name)}* for ${role}`,
    block("Snapshot", snapshot),
    block("Sales record", selling),
    block("Your must-haves", fit),
    take.trim() ? `*Why I recommend them*\n${take.trim()}` : "",
    "Full profile and CV are on your portal: https://jobs.staffanchor.com/client-portal\nShould I line up a conversation?",
    me ? `${me}, StaffAnchor` : "StaffAnchor",
  ]
    .filter(Boolean)
    .join("\n\n");
  const gaps = [!selling[3] && !selling[4] && "quota and achievement", !selling[2] && "deal size", !selling[0] && "what they sell", !snapshot[5] && "notice period", !snapshot[4] && "expected pay"].filter(Boolean) as string[];
  return { message, gaps };
}

export default function ClientWhatsApp({ link, role, me }: { link: MandateCandidateRow; role: string; me: string }) {
  const [take, setTake] = useState("");
  const [edited, setEdited] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const { message, gaps } = build(link, role, take, me);
  const shown = edited ?? message;

  return (
    <div className="space-y-2.5 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
      <p className="text-[14px] font-semibold text-slate-900 dark:text-slate-100">WhatsApp summary for the client</p>
      {edited === null && (
        <input value={take} onChange={(e) => setTake(e.target.value)} placeholder="Why do you recommend them? One or two lines, in your words" className="w-full rounded-lg border border-slate-200 bg-transparent px-2.5 py-1.5 text-[13px] dark:border-slate-700" />
      )}
      <textarea value={shown} onChange={(e) => setEdited(e.target.value)} rows={Math.min(22, shown.split("\n").length + 1)} aria-label="Message to the client" className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[13px] leading-relaxed dark:border-slate-700 dark:bg-slate-800" />
      {gaps.length > 0 && <p className="text-[13px] text-amber-700 dark:text-amber-400">Not on file, so left out: {gaps.join(", ")}. A hiring manager will ask. Add it under Call &amp; details.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <a href={`https://wa.me/?text=${encodeURIComponent(shown)}`} target="_blank" rel="noopener noreferrer" data-claim-handled className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-[14px] font-semibold text-white hover:bg-emerald-700">
          <MessageCircle className="h-4 w-4" /> Open in WhatsApp
        </a>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(shown);
              setCopied("Copied");
            } catch {
              setCopied("Could not copy. Select the text and copy it.");
            }
          }}
          className="h-9 rounded-lg border border-slate-200 px-4 text-[14px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
        >
          Copy
        </button>
        {edited !== null && <button type="button" onClick={() => setEdited(null)} className="text-[13px] font-medium text-teal-700 hover:underline">Start again</button>}
        {copied && <span role="status" className="text-[13px] text-slate-500">{copied}</span>}
      </div>
    </div>
  );
}
