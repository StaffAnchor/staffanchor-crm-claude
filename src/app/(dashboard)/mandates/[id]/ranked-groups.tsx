"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, ChevronDown, Loader2, MessageCircle, Mic, Phone, Send, UserPlus, X } from "lucide-react";
import { voiceChipClass } from "@/components/voice-chip";
import { createClient } from "@/lib/supabase/client";
import { applyStageChange } from "@/lib/mandate-stage";
import { CvButtons } from "@/components/candidate-card-layout";
import { SkillsStrip } from "@/components/candidate-facts-strip";
import CandidateCallPanel from "./candidate-call-panel";
import { NextLine, PaneTabs } from "@/components/pipeline-ui";
import { payWarning, tidyName, tidyNotice, tidyPlace } from "@/lib/display";
import PipelineTemplateActions from "./pipeline-template-actions";
import WriteWhatsAppButton from "./write-whatsapp-button";
import WhatsAppReview from "@/components/whatsapp-review";
import { useWhatsAppTemplates } from "@/lib/use-whatsapp-templates";
import { POOL_TIER_LABEL, type PoolTier } from "@/lib/talent-pool";
import type { Ranked } from "@/lib/role-match";
import ClaimScope from "@/components/claims/claim-scope";
import ClaimChips, { claimRowTint, type RowClaims } from "@/components/claims/claim-chips";
import PaidCallBadge from "@/components/paid-call-badge";
import type { PaidCall } from "@/lib/paid-calls";
import { FIT_WORDS, type FitVerdict } from "@/lib/fit-verdict";

const GROUPS: { key: FitVerdict; label: string; blurb: string; tone: string }[] = [
  { key: "Strong Fit", label: FIT_WORDS["Strong Fit"], blurb: "Does this job today, sells the right thing, and city, pay and experience all line up.", tone: "bg-emerald-600" },
  { key: "Fit with Reservations", label: FIT_WORDS["Fit with Reservations"], blurb: "Nothing rules them out. Some give and take: a nearby city, a little over on pay or experience, or a smaller gap.", tone: "bg-teal-600" },
  { key: "Needs a call", label: FIT_WORDS["Needs a call"], blurb: "Too much is not known yet to judge. A call settles it.", tone: "bg-amber-500" },
  { key: "Not a Fit", label: FIT_WORDS["Not a Fit"], blurb: "Something rules them out, or two or more things are off. The reason is on each person.", tone: "bg-slate-500" },
];

const PER_PAGE = 15;

// The few reasons that cover almost every "no". The codes are the same ones the long list used, so what the system learns is unchanged.
const QUICK_REASONS: { value: string; label: string }[] = [
  { value: "wrong_level", label: "Wrong level (too junior or too senior)" },
  { value: "wrong_world", label: "Sells something else" },
  { value: "wrong_city", label: "Location does not work" },
  { value: "pay_too_high", label: "Pay too high" },
  { value: "not_interested", label: "Not interested" },
  { value: "wrong_role", label: "Different kind of job" },
];

function QuickNotAFit({ onPick }: { onPick: (reason: string) => void }) {
  return (
    <details className="relative">
      <summary className="inline-flex h-8 cursor-pointer list-none items-center gap-1 rounded-lg border border-slate-200 px-3 text-[13px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 [&::-webkit-details-marker]:hidden"><X className="h-3.5 w-3.5" /> Not a fit <ChevronDown className="h-3 w-3 opacity-60" /></summary>
      <div className="absolute right-0 z-30 mt-1 w-64 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
        <p className="px-2.5 pb-1 pt-1.5 text-[12px] font-medium uppercase tracking-wide text-slate-400">Why not?</p>
        {QUICK_REASONS.map((r) => (
          <button key={r.value} type="button" onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); onPick(r.value); }} className="block w-full rounded-lg px-2.5 py-2 text-left text-[14px] text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800">{r.label}</button>
        ))}
      </div>
    </details>
  );
}

const stabilityRead = (n: number) => (n >= 70 ? { word: "Stable", cls: "bg-emerald-50 text-emerald-700" } : n >= 50 ? { word: "Some job hopping", cls: "bg-amber-50 text-amber-800" } : { word: "Frequent job changes", cls: "bg-rose-50 text-rose-700" });

const MISSING_LABEL: Record<string, string> = { current_ctc: "current pay", expected_ctc: "expected pay", notice: "notice period", industries: "industries", cv_unread: "CV not read", current_employer: "company", relocation: "relocation", city: "city" };
const missingText = (m: string[] | null | undefined) => (m ?? []).slice(0, 3).map((k) => MISSING_LABEL[k] ?? k.replace(/_/g, " ")).join(", ");

const REACHED_LABEL: Record<string, string> = { sent: "Messaged", interested: "Said yes", not_now: "Not now" };
type Where = "all" | "here" | "reloc" | "unknown";
const RELOC_OK = new Set(["Yes", "Maybe", "Depends upon Option"]);

export default function RankedGroups({ mandateId, roleTitle = null, roleCluster = null, ranked: allRanked, reached = {}, cities = [], memory = {}, extra = {}, history = {}, claims = {}, paid = {}, fits }: { mandateId: string; roleTitle?: string | null; roleCluster?: string | null; ranked: Ranked[]; reached?: Record<string, { status: string; at: string }>; cities?: string[]; memory?: Record<string, { at: string; summary: string; wants?: string[]; dealbreakers?: string[] }>; extra?: Record<string, { stability: number | null; voice: boolean; call: { outcome: string | null; at: string } | null }>; history?: Record<string, string[]>; claims?: Record<string, RowClaims>; paid?: Record<string, PaidCall>; fits: Record<string, FitVerdict> }) {
  const router = useRouter();
  const flags = useWhatsAppTemplates();
  const [reviewing, setReviewing] = useState(false);
  // Where they are, for a role tied to a city: in the city, elsewhere but open to moving, or elsewhere with no answer yet.
  const [where, setWhere] = useState<Where>("all");
  const placeOf = (r: Ranked): Exclude<Where, "all"> => (r.metro && cities.includes(r.metro) ? "here" : RELOC_OK.has(r.row.open_to_relocation ?? "") ? "reloc" : "unknown");
  const whereCounts = useMemo(() => {
    const n = { here: 0, reloc: 0, unknown: 0 };
    for (const r of allRanked) n[placeOf(r)]++;
    return n;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allRanked, cities]);
  const ranked = useMemo(
    () => (where === "all" ? allRanked : allRanked.filter((r) => placeOf(r) === where)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allRanked, where, cities]
  );
  const counts = useMemo(() => Object.fromEntries(GROUPS.map((g) => [g.key, ranked.filter((r) => fits[r.row.candidate_id] === g.key).length])) as Record<FitVerdict, number>, [ranked, fits]);
  const first = (GROUPS.find((g) => counts[g.key] > 0) ?? GROUPS[0]).key;
  const [tab, setTab] = useState<FitVerdict>(first);
  const [shown, setShown] = useState(PER_PAGE);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [paneTab, setPaneTab] = useState<"overview" | "call">("overview");
  const [mobileOpen, setMobileOpen] = useState(false);

  async function dismiss(candidateId: string, reason: string) {
    if (!reason) return;
    setGone((g) => new Set(g).add(candidateId));
    const res = await fetch(`/api/mandates/${mandateId}/dismiss`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ candidate_id: candidateId, reason }) });
    if (!res.ok) {
      setGone((g) => new Set([...g].filter((x) => x !== candidateId)));
      setMsg("Couldn't save that reason, so the person was not removed. Try again.");
    }
  }

  // Local people come first within a group when the role is tied to a city; otherwise the order is the score.
  const owedCall = (id: string) => !!paid[id] && paid[id].state !== "called";
  const list = ranked
    .filter((r) => fits[r.row.candidate_id] === tab && !gone.has(r.row.candidate_id))
    .sort((a, b) => Number(owedCall(b.row.candidate_id)) - Number(owedCall(a.row.candidate_id)) || (cities.length ? Number(placeOf(b) === "here") - Number(placeOf(a) === "here") : 0) || b.score - a.score);

  const addPicked = () => addList(ranked.filter((r) => picked.has(r.row.candidate_id)));
  async function addList(chosen: Ranked[]) {
    if (chosen.length === 0) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/mandates/${mandateId}/role-card/add`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ candidates: chosen.map((r) => ({ id: r.row.candidate_id, score: r.score, note: r.matched.slice(0, 3).join("; ") })) }),
      });
      const d = await res.json().catch(() => ({}));
      setMsg(res.ok ? `Added ${d.added} to the pipeline.` : d.error ?? "Couldn't add.");
      setPicked((p) => new Set([...p].filter((id) => !chosen.some((r) => r.row.candidate_id === id))));
      if (res.ok) setGone((g) => new Set([...g, ...chosen.map((r) => r.row.candidate_id)]));
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  // Add to the pipeline and share with the client in one go. The client only ever sees a person whose call and details are
  // complete, so when something is missing the person is still added and we say what is left.
  async function shareNow(r: Ranked) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/mandates/${mandateId}/role-card/add`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ candidates: [{ id: r.row.candidate_id, score: r.score, note: r.matched.slice(0, 3).join("; ") }] }) });
      const d = await res.json().catch(() => ({}));
      const linkId = (d.links as { candidate_id: string; link_id: string }[] | undefined)?.find((x) => x.candidate_id === r.row.candidate_id)?.link_id;
      if (!res.ok || !linkId) return setMsg(d.error ?? "Couldn't add them to the pipeline.");
      const supabase = createClient();
      const { error } = await supabase.from("candidate_mandate_links").update({ in_shortlist: true }).eq("id", linkId);
      if (error) {
        setGone((g) => new Set(g).add(r.row.candidate_id));
        router.refresh();
        setMsg(error.message.includes("NOT_CLIENT_READY") ? `${r.row.full_name ?? "They"} are in the pipeline, but the client can only see complete profiles. Open the Pipeline tab, finish the call and details, then share.` : error.message);
        return;
      }
      await applyStageChange(supabase, { linkId, candidateId: r.row.candidate_id, mandateId, candidateName: r.row.full_name ?? "Candidate", mandateLabel: roleTitle ?? "Role", previousStage: "sourced", newStage: "submitted", source: "recruiter" }).catch(() => {});
      setGone((g) => new Set(g).add(r.row.candidate_id));
      setMsg(`${r.row.full_name ?? "They"} is in the pipeline and now visible to the client.`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  // The best people nobody has messaged about this role yet: the strong fits, up to 15.
  const readyToReach = ranked.filter((r) => fits[r.row.candidate_id] === "Strong Fit" && !reached[r.row.candidate_id]).slice(0, 15);
  const selectReady = () => {
    setTab("Strong Fit");
    setPicked(new Set(readyToReach.map((r) => r.row.candidate_id)));
  };
  const reachIds = ranked.filter((r) => picked.has(r.row.candidate_id)).map((r) => r.row.candidate_id);
  const post = (body: Record<string, unknown>) =>
    fetch("/api/whatsapp/role-opportunity", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mandateId, candidateIds: reachIds, ...body }) }).then(async (r) => ({ res: r, d: await r.json().catch(() => ({})) }));

  const fmtShort = (iso: string) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "earlier");
  const factsOf = (r: Ranked) => {
    const c = r.row;
    return [
      c.total_experience_years != null ? `${Number(c.total_experience_years)} yrs` : null,
      c.current_fixed_ctc != null || c.expected_fixed_ctc != null ? `${c.current_fixed_ctc != null ? Number(c.current_fixed_ctc) : "—"} → ${c.expected_fixed_ctc != null ? Number(c.expected_fixed_ctc) : "—"} LPA` : null,
      tidyNotice(c.notice_period),
      r.metro ?? tidyPlace(c.current_location),
    ].filter(Boolean) as string[];
  };
  // One line in words: their answer to us, else a pay figure to check, else the first gap, else the first plus.
  function standing(r: Ranked): { text: string; cls: string; title?: string } {
    const id = r.row.candidate_id;
    const sent = reached[id];
    const said = sent ? REACHED_LABEL[sent.status] ?? "Messaged" : "";
    const called = memory[id] ? `Spoke ${fmtShort(memory[id].at)}` : "";
    const lead = [said, called].filter(Boolean);
    const gap = payWarning(r.row.current_fixed_ctc, r.row.expected_fixed_ctc) ? "Check the pay figure" : r.gaps[0];
    const text = [...lead, gap ?? r.matched[0]].filter(Boolean).join(" · ") || "No reasons yet";
    const cls = sent?.status === "interested" ? "text-emerald-700 dark:text-emerald-400" : gap ? "text-amber-700 dark:text-amber-400" : r.matched[0] ? "text-emerald-700 dark:text-emerald-400" : "text-slate-500";
    return { text, cls, title: [...r.gaps, ...r.matched].join("\n") || undefined };
  }

  function renderMatchRow(r: Ranked, activeRowId: string | null) {
    const c = r.row;
    const isActive = activeRowId === c.candidate_id;
    const where = standing(r);
    return (
      <li key={c.candidate_id} className={`border-b border-slate-100 last:border-b-0 dark:border-slate-800 ${claimRowTint(claims[c.candidate_id]?.claims, isActive) ?? (isActive ? "bg-slate-100 dark:bg-slate-800" : "hover:bg-slate-50 dark:hover:bg-slate-800/50")}`}>
        <div className="group flex items-start gap-2.5 px-3 py-3">
          <input type="checkbox" checked={picked.has(c.candidate_id)} onChange={() => toggle(c.candidate_id)} aria-label={`Select ${c.full_name ?? "candidate"}`} className={`mt-1 h-3.5 w-3.5 shrink-0 accent-teal-600 ${picked.size ? "" : "opacity-40 group-hover:opacity-100"}`} />
          <button type="button" aria-current={isActive} onClick={() => { setActiveId(c.candidate_id); setMobileOpen(true); }} className="min-w-0 flex-1 text-left">
            <span className="block truncate text-[15px] font-semibold text-slate-900 dark:text-slate-100">{tidyName(c.full_name ?? "Unnamed")}</span>
            <span className="block truncate text-[13px] text-slate-600 dark:text-slate-300">{[c.current_job_title, c.current_employer].filter(Boolean).join(" · ")}</span>
            <span className="block truncate text-[13px] tabular-nums text-slate-500">{factsOf(r).join(" · ") || "No facts yet"}</span>
            <span className={`mt-0.5 block truncate text-[13px] ${where.cls}`} title={where.title}>{where.text}</span>
            <ClaimChips row={claims[c.candidate_id]} />
            {owedCall(c.candidate_id) && <span className="mt-1 block"><PaidCallBadge call={paid[c.candidate_id]} /></span>}
          </button>
        </div>
      </li>
    );
  }

  function renderMatchPane(r: Ranked) {
    const c = r.row;
    const m = memory[c.candidate_id];
    const spoke = !!m;
    const name = tidyName(c.full_name ?? "Unnamed");
    const toConfirm = [...(c.readiness_missing ?? []).map((k) => MISSING_LABEL[k] ?? k.replace(/_/g, " ")), ...r.gaps.filter((g) => /not known|confirm|not asked/i.test(g))].filter((x, i, arr) => arr.indexOf(x) === i).slice(0, 4);
    const strongGap = r.gaps.find((g) => /not .*(NCR|Mumbai|Pune|Bengaluru|Hyderabad|Chennai|Kolkata|Ahmedabad)|abroad/i.test(g));
    const callButton = (label: string) => <button type="button" onClick={() => setPaneTab("call")} className="rounded-lg border border-slate-300 px-3 py-1.5 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200">{label}</button>;
    const next: { tone: "go" | "warn" | "stop" | "info"; title: string; detail?: string; actions?: React.ReactNode } = reached[c.candidate_id]?.status === "interested"
      ? { tone: "go", title: "Said yes to this role", detail: "Call to confirm pay, notice and relocation, then add to the pipeline.", actions: callButton("Open the call form") }
      : spoke
        ? fits[c.candidate_id] === "Not a Fit"
          ? { tone: "warn", title: "Spoken to, but not a fit for this role", detail: r.gaps[0] }
          : { tone: "go", title: "Spoken to, a good match: add to the pipeline", detail: m?.summary || undefined }
        : strongGap
          ? { tone: "warn", title: "Location is the problem", detail: `${strongGap}. Ask if they would move before spending time.`, actions: callButton("Call and ask") }
          : { tone: "info", title: fits[c.candidate_id] === "Strong Fit" ? "A strong fit nobody has spoken to yet" : fits[c.candidate_id] === "Not a Fit" ? "Not a fit on the facts we have" : "Worth a call", detail: toConfirm.length ? `Confirm: ${toConfirm.join(" · ")}` : undefined, actions: callButton("Open the call form") };
    const ex = extra[c.candidate_id];
    const called = ex?.call ?? null;
    const stab = ex?.stability ?? null;
    const quietLine = [
      called ? `Called ${fmtShort(called.at)}${called.outcome && called.outcome !== "reached" ? ` (${called.outcome.replace(/_/g, " ")})` : ""}` : spoke ? `Called ${fmtShort(m!.at)}` : "Not called yet",
      stab != null ? `Stability ${stab} of 100, ${stabilityRead(stab).word.toLowerCase()}` : null,
      `Match ${Math.min(100, Math.round(r.score))} of 100`,
      c.open_to_relocation ? `Open to moving: ${c.open_to_relocation.toLowerCase()}` : null,
      c.pool_tier ? `Pool: ${POOL_TIER_LABEL[c.pool_tier as PoolTier]}` : null,
      history[c.candidate_id]?.length ? `Earlier: ${history[c.candidate_id].join("; ")}` : null,
      c.sub_group,
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <ClaimScope key={c.candidate_id} candidateId={c.candidate_id} name={name}>
      <div className="flex min-h-0 flex-col">
        <div className="sticky top-0 z-10 bg-white dark:bg-slate-900">
        <div className="flex flex-wrap items-start gap-4 border-b border-slate-100 p-5 dark:border-slate-800">
          <button type="button" onClick={() => setMobileOpen(false)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[13px] lg:hidden"><ArrowLeft className="h-3.5 w-3.5" /> List</button>
          <div className="min-w-[180px] flex-1">
            <a href={`/candidates/${c.candidate_id}`} target="_blank" rel="noopener noreferrer" className="text-[20px] font-semibold leading-tight tracking-tight text-slate-900 hover:underline dark:text-slate-100">{name}</a>
            <p className="truncate text-[13px] text-slate-500">{[c.current_job_title, c.current_employer].filter(Boolean).join(" at ") || "No role on file"}</p>
            <p className="mt-0.5 text-[13px] tabular-nums text-slate-500">{factsOf(r).join(" · ")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={busy} onClick={() => void addList([r])} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-teal-600 px-3 text-[13px] font-semibold text-white hover:bg-teal-700 disabled:opacity-50" title="Adds them to the pipeline without telling the client"><UserPlus className="h-3.5 w-3.5" /> Add to pipeline</button>
            <button type="button" disabled={busy} onClick={() => void shareNow(r)} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200" title="Adds them to the pipeline and shows them to the client"><Send className="h-3.5 w-3.5" /> Share with client</button>
            <div className="[&>button]:h-8 [&>button]:whitespace-nowrap"><WriteWhatsAppButton candidateId={c.candidate_id} name={c.full_name ?? "there"} role={roleTitle} /></div>
            <QuickNotAFit onPick={(reason) => dismiss(c.candidate_id, reason)} />
          </div>
        </div>
        <PaneTabs tabs={[{ key: "overview", label: "Overview" }, { key: "call", label: "Call & details", dot: !spoke && !called }]} value={paneTab} onChange={setPaneTab} />
        </div>
        <div className="min-h-0 flex-1 space-y-4 p-5">
          <NextLine tone={next.tone} title={next.title} detail={next.detail}>{paneTab === "call" ? null : next.actions}</NextLine>
          {paneTab === "overview" ? (
            <div className="space-y-4">
              <p className="text-[13px] leading-6 text-slate-500">
                {quietLine}
                {ex?.voice && <> · <a href={`/candidates/${c.candidate_id}`} target="_blank" rel="noopener noreferrer" className={`${voiceChipClass} hover:bg-teal-700`}><Mic className="h-3 w-3" /> Voice note</a></>}
              </p>
              {payWarning(c.current_fixed_ctc, c.expected_fixed_ctc) && <p className="text-[14px] font-medium text-amber-700">{payWarning(c.current_fixed_ctc, c.expected_fixed_ctc)} Check it on a call.</p>}
              <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                <p className="mb-2 text-[14px] font-semibold text-slate-900 dark:text-slate-100">Why this match</p>
                <ul className="space-y-1.5 text-[14px] text-slate-700 dark:text-slate-300">
                  {r.matched.map((x) => (<li key={x} className="flex gap-2"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" /> {x}</li>))}
                  {r.gaps.map((x) => (<li key={x} className="flex gap-2"><span className="mx-1 mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" /> {x}</li>))}
                  {r.matched.length + r.gaps.length === 0 && <li className="text-slate-400">No reasons yet.</li>}
                </ul>
                {c.readiness_tier && c.readiness_tier !== "ready" && (c.readiness_missing?.length ?? 0) > 0 && <p className="mt-2 text-[13px] text-amber-800 dark:text-amber-300">To confirm on a call: {missingText(c.readiness_missing)}</p>}
              </div>
              <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                <p className="mb-1.5 text-[14px] font-semibold text-slate-900 dark:text-slate-100">What we remember from calls</p>
                {m ? (
                  <div className="space-y-1.5 text-[14px]">
                    {m.summary && <p className="text-slate-700 dark:text-slate-300"><span className="font-medium">Spoke {fmtShort(m.at)}:</span> {m.summary}</p>}
                    <div className="flex flex-wrap gap-1.5">
                      {(m.wants ?? []).map((w) => (<span key={w} className="rounded-full bg-emerald-50 px-2 py-0.5 text-[13px] text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">Wants: {w}</span>))}
                      {(m.dealbreakers ?? []).map((w) => (<span key={w} className="rounded-full bg-rose-50 px-2 py-0.5 text-[13px] text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">Will not accept: {w}</span>))}
                    </div>
                  </div>
                ) : (
                  <p className="flex items-center gap-1.5 text-[14px] text-slate-400"><MessageCircle className="h-3.5 w-3.5" /> Nothing yet. Fill in the call form, and what they say shows here and feeds matching.</p>
                )}
              </div>
              <details className="group rounded-xl bg-slate-50/70 px-4 py-3 dark:bg-slate-800/40">
                <summary className="cursor-pointer list-none text-[14px] font-medium text-slate-700 dark:text-slate-200 [&::-webkit-details-marker]:hidden">Summary and skills <span className="font-normal text-slate-500 group-open:hidden">Show</span></summary>
                <div className="mt-3 space-y-3">
                  {c.summary && <p className="text-[14px] text-slate-600 dark:text-slate-300">{c.summary}</p>}
                  <SkillsStrip candidateId={c.candidate_id} roleText={roleTitle ?? ""} />
                </div>
              </details>
              <div className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
                <CvButtons candidateId={c.candidate_id} name={c.full_name} />
              </div>
              <PipelineTemplateActions candidateId={c.candidate_id} mandateId={mandateId} stage="sourced" missing={[]} showOpportunity />
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[14px] dark:bg-slate-800/60">
                <span className="text-slate-600 dark:text-slate-300">Fill this in when you speak to them. What they say is remembered and used for every future match.</span>
                <a href={`/candidates/${c.candidate_id}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 font-medium"><Phone className="h-3.5 w-3.5" /> Phone is on the profile</a>
              </div>
              <CandidateCallPanel key={c.candidate_id} candidateId={c.candidate_id} roleCluster={roleCluster} onDone={() => router.refresh()} />
            </div>
          )}
        </div>
      </div>
      </ClaimScope>
    );
  }

  const toggle = (id: string) => setPicked((p) => (p.has(id) ? new Set([...p].filter((x) => x !== id)) : new Set(p).add(id)));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <div className="flex gap-5">
          {GROUPS.map((g) => (
            <button key={g.key} type="button" onClick={() => { setTab(g.key); setShown(PER_PAGE); }} aria-pressed={tab === g.key} title={g.blurb} className={`inline-flex items-center gap-1.5 border-b-2 pb-1 text-[14px] font-medium ${tab === g.key ? "border-teal-600 text-slate-900 dark:text-slate-100" : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"}`}>
              {g.label} <span className="text-[13px] tabular-nums text-slate-400">{counts[g.key]}</span>
            </button>
          ))}
        </div>
        {cities.length > 0 && (
          <select value={where} onChange={(e) => { setWhere(e.target.value as Where); setShown(PER_PAGE); }} aria-label="Where they are" className="h-8 cursor-pointer rounded-lg border-0 bg-transparent px-1 text-[13px] text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
            <option value="all">Anywhere ({allRanked.length})</option>
            <option value="here">In {cities.join(" / ")} ({whereCounts.here})</option>
            <option value="reloc">Elsewhere, open to moving ({whereCounts.reloc})</option>
            <option value="unknown">Elsewhere, not asked yet ({whereCounts.unknown})</option>
          </select>
        )}
        {readyToReach.length > 0 && flags?.opportunity && picked.size === 0 && (
          <button type="button" onClick={selectReady} className="ml-auto text-[13px] font-semibold text-teal-700 hover:underline dark:text-teal-300" title="Ticks them. Nothing is sent until you review and press Send.">
            Select {readyToReach.length} strong fit{readyToReach.length === 1 ? "" : "s"} not told yet
          </button>
        )}
        {where === "unknown" && <span className="text-[13px] text-slate-400">Ask on a call whether they would relocate.</span>}
        {msg && <span className="text-[13px] text-slate-600 dark:text-slate-300">{msg}</span>}
        {picked.size > 0 && (
          <div className="ml-auto flex items-center gap-2 rounded-xl bg-slate-900 px-3 py-1.5 text-white dark:bg-slate-100 dark:text-slate-900">
            <span className="text-[13px] font-medium">{picked.size} ticked</span>
            {flags?.opportunity && (
              <button type="button" onClick={() => setReviewing(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1 text-[13px] font-semibold text-white hover:bg-emerald-500"><MessageCircle className="h-3.5 w-3.5" /> Tell them about this role</button>
            )}
            <button type="button" onClick={addPicked} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-500 px-3 py-1 text-[13px] font-semibold text-white hover:bg-teal-400 disabled:opacity-50">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />} Add to pipeline
            </button>
            <button type="button" onClick={() => setPicked(new Set())} className="text-[13px] underline opacity-80">Clear</button>
          </div>
        )}
      </div>

      {list.length === 0 && <p className="rounded-ros-lg border border-dashed border-slate-300 p-6 text-center text-[14px] text-slate-500 dark:border-slate-700">No one in this group yet. The card may be too narrow: try adding more &quot;also fine&quot; worlds or cities.</p>}

      {list.length > 0 && (() => {
        const needle = q.trim().toLowerCase();
        const shownRows = (needle ? list.filter((r) => [r.row.full_name, r.row.current_employer, r.row.current_job_title, r.row.current_location, r.metro].filter(Boolean).join(" ").toLowerCase().includes(needle)) : list).slice(0, shown);
        const active = shownRows.find((r) => r.row.candidate_id === activeId) ?? shownRows[0] ?? null;
        return (
          <div className="grid items-start gap-3 lg:grid-cols-[minmax(350px,430px)_minmax(0,1fr)]">
            <ul className={`${mobileOpen ? "hidden lg:block" : ""} overflow-hidden rounded-ros-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:max-h-[calc(100vh-190px)] lg:overflow-y-auto`}>
              <li className="sticky top-0 z-[2] border-b border-slate-100 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, company, city" aria-label="Search this list" className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-[14px] outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-800" />
              </li>
              {shownRows.length === 0 && <li className="p-6 text-center text-[14px] text-slate-400">No one matches that search.</li>}
              {shownRows.map((r) => renderMatchRow(r, active?.row.candidate_id ?? null))}
            </ul>
            <div className={`${mobileOpen ? "" : "hidden lg:block"} rounded-ros-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:sticky lg:top-3 lg:max-h-[calc(100vh-190px)] lg:overflow-y-auto`}>
              {active ? renderMatchPane(active) : null}
            </div>
          </div>
        );
      })()}
      {list.length > shown && (
        <button type="button" onClick={() => setShown((s) => s + PER_PAGE)} className="text-[14px] font-medium text-teal-600 hover:underline">
          Show {Math.min(PER_PAGE, list.length - shown)} more of {list.length - shown}
        </button>
      )}
      {reviewing && (
        <WhatsAppReview
          title={`Tell ${reachIds.length} ${reachIds.length === 1 ? "person" : "people"} about this role`}
          loadPreview={async () => {
            const { d } = await post({ preview: true });
            if (d.ok === false || !d.preview) return { ok: false, error: d.error ?? "Couldn't prepare the messages." } as const;
            if (!d.preview.recipients || d.preview.recipients < 1) return { ok: false, error: "None of them can be messaged right now: opted out, no usable number, or already messaged in the last 30 days." } as const;
            return { ok: true, preview: d.preview } as const;
          }}
          send={async () => {
            const { res, d } = await post({});
            if (!res.ok || d.ok === false) return { ok: false, text: d.error ?? "That didn't work. Nothing was sent." };
            const skipped = (d.noPhone ?? 0) + (d.optedOut ?? 0) + (d.alreadySent ?? 0) + (d.claimed ?? 0);
            return { ok: d.sent > 0, text: `Sent to ${d.sent}.${skipped ? ` Skipped ${skipped} (no usable number, opted out, or messaged in the last 30 days).` : ""}${d.over ? ` ${d.over} more were not included, 20 per send.` : ""}${d.failed ? ` ${d.failed} failed.` : ""}` };
          }}
          onDone={() => {
            setPicked(new Set());
            router.refresh();
          }}
          onClose={() => setReviewing(false)}
        />
      )}
    </div>
  );
}
