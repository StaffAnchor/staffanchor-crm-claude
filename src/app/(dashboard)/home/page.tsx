import { getViewer } from "@/lib/viewer";
import { TURN_STAGES_DONE, splitTurns, type TurnRow } from "@/lib/needs-ok";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Briefcase, CalendarClock, Hourglass, IndianRupee, MessageCircle, Reply, Trophy, type LucideIcon } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { adminDb } from "@/lib/pro-sessions/core";
import { loadTodayDesk } from "@/lib/today-desk";
import { loadClientReplies, type ClientReply } from "@/lib/client-replies";
import { loadWaiting, type WaitingItem } from "@/lib/waiting-queue";
import { inr, loadFees, loadPlaced, type PlacedResult } from "@/lib/anchor/data";
import { loadUninvoiced } from "@/lib/uninvoiced";
import AnchorBox from "@/components/anchor/anchor-box";
import { myClaims } from "@/lib/claims";
import { lapsesSoon } from "@/lib/claim-rules";

export const dynamic = "force-dynamic";

type Tone = "urgent" | "attention" | "calm";
const ICON_TONE: Record<Tone, string> = {
  urgent: "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300",
  attention: "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
  calm: "bg-teal-50 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300",
};
const CARD_TONE: Record<Tone, string> = {
  urgent: "bg-rose-50 dark:bg-rose-950/30",
  attention: "bg-amber-50 dark:bg-amber-950/30",
  calm: "bg-teal-50/70 dark:bg-teal-950/20",
};
const VALUE_TONE: Record<Tone, string> = {
  urgent: "text-rose-700 dark:text-rose-300",
  attention: "text-amber-700 dark:text-amber-300",
  calm: "text-slate-900 dark:text-slate-100",
};

// One row per area: what it is, one line of why, the number that matters. Opens its own page in a new tab.
function Box({ href, icon: Icon, title, value, sub, tone = "calm" }: { href: string; icon: LucideIcon; title: string; value: string; sub: string; tone?: Tone }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`ros-focusable group flex min-h-[132px] flex-col justify-between rounded-2xl p-4 transition-transform hover:-translate-y-0.5 ${CARD_TONE[tone]}`}>
      <div className="flex items-start justify-between gap-3">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/80 dark:bg-slate-900/60 ${VALUE_TONE[tone]}`}><Icon className="h-5 w-5" aria-hidden /></span>
        <p className={`text-[40px] font-bold leading-none tracking-tight tabular-nums ${VALUE_TONE[tone]}`}>{value}</p>
      </div>
      <div className="mt-3 min-w-0">
        <p className="text-[16px] font-bold leading-snug text-slate-900 dark:text-slate-100">{title}</p>
        <p className="mt-0.5 line-clamp-2 text-[14px] text-slate-600 dark:text-slate-400">{sub}</p>
      </div>
    </a>
  );
}

const age = (h: number) => (h >= 24 ? `${Math.floor(h / 24)} days` : `${h} hours`);

export default async function HomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const profile = await getViewer(supabase);
  const viewerId = profile?.id ?? user.id;
  const name = profile?.full_name ?? (profile?.email ? profile.email.split("@")[0] : null);
  const isAdmin = profile?.role === "admin";
  const admin = adminDb();

  const noReplies: { items: ClientReply[]; unseen: number } = { items: [], unseen: 0 };
  const noWaiting: WaitingItem[] = [];
  const noPlaced: PlacedResult = { rows: [], counts: { "30": 0, "60": 0, "90": 0, life: 0 } };
  const [desk, replies, waiting, placed, fees, uninvoiced, claimed] = await Promise.all([
    loadTodayDesk(supabase, viewerId, name),
    loadClientReplies(supabase).catch(() => noReplies),
    admin ? loadWaiting(admin).catch(() => noWaiting) : Promise.resolve(noWaiting),
    loadPlaced(supabase, 30).catch(() => noPlaced),
    isAdmin && admin ? loadFees(admin, 30).catch(() => null) : Promise.resolve(null),
    isAdmin && admin ? loadUninvoiced(admin).catch(() => []) : Promise.resolve([]),
    myClaims(supabase, viewerId).catch((): { id: string; expiresAt: string }[] => []),
  ]);
  // Review before sharing: how many are this person's turn.
  const { data: turnRows } = await supabase
    .from("candidate_mandate_links")
    .select("ok_status, ok_reviewer, ok_asked_by, mandates!inner(status, is_archived)")
    .in("ok_status", ["waiting", "check", "ok"])
    .eq("in_shortlist", false)
    .not("stage", "in", TURN_STAGES_DONE)
    .neq("mandates.status", "closed")
    .eq("mandates.is_archived", false);
  const turns = splitTurns((turnRows ?? []) as unknown as TurnRow[], { id: viewerId, isAdmin, isReviewer: isAdmin || !!profile?.can_review }).count;
  const now = new Date().getTime();
  const lapsing = claimed.filter((c) => lapsesSoon(c.expiresAt, now)).length;

  const decisions = desk.decisions.length + desk.moreDecisions;
  const employers = waiting.filter((w) => w.kind === "employer").length;
  const oldest = waiting.reduce((m, w) => Math.max(m, w.hoursWaiting), 0);
  const passes = replies.items.filter((r) => r.kind === "not_interested" && r.unseen).length;
  const likes = replies.items.filter((r) => (r.kind === "interested" || r.kind === "interview_requested" || r.kind === "offer_intent") && r.unseen).length;
  const behind = desk.roles.filter((r) => r.health === "behind");
  const slow = desk.roles.filter((r) => r.health === "slow");
  const need = waiting.length + replies.unseen + decisions;
  const firstName = desk.firstName || "there";

  return (
    <div className="mx-auto min-h-screen max-w-[1500px] bg-white dark:bg-slate-900 md:border-x md:border-slate-200/80 md:dark:border-slate-800">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200/80 px-4 py-5 dark:border-slate-800">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight text-slate-900 dark:text-slate-100">{desk.greeting}, {firstName}</h1>
          <p className="mt-1 text-[15px] text-slate-500 dark:text-slate-400">
            {need === 0 ? "Nothing is waiting on you. A good moment to find new candidates." : `${need} ${need === 1 ? "thing needs" : "things need"} you: ${waiting.length} waiting for a reply, ${replies.unseen} new client ${replies.unseen === 1 ? "reply" : "replies"}, ${decisions} ${decisions === 1 ? "role needs" : "roles need"} a decision.`}
          </p>
        </div>
      </header>

      {turns > 0 && (
        <Link href="/waiting-ok" className="block border-b border-slate-200/80 bg-amber-50/60 px-4 py-3 text-[15px] text-amber-900 hover:bg-amber-50 dark:border-slate-800 dark:bg-amber-950/20 dark:text-amber-100">
          <b>Your turn on {turns} {turns === 1 ? "profile" : "profiles"}.</b> Open To do →
        </Link>
      )}

      {claimed.length > 0 && (
        <a href="/candidates?queue=claimed" className="block border-b border-slate-200/80 px-4 py-3 text-[15px] text-slate-800 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800/50">
          <b>
            You said you&apos;d reach out to {claimed.length} {claimed.length === 1 ? "person" : "people"}.
          </b>{" "}
          {lapsing > 0 ? <span className="font-semibold text-amber-700 dark:text-amber-400">{lapsing} will be freed within a day if you don&apos;t contact them. </span> : null}
          See them →
        </a>
      )}

      {uninvoiced.length > 0 && (
        <a href="/placements?view=invoices" className="block border-b border-slate-200/80 bg-amber-50/60 px-4 py-3 text-[15px] text-amber-900 hover:bg-amber-50 dark:border-slate-800 dark:bg-amber-950/20 dark:text-amber-100">
          <b>
            {uninvoiced.length} website payment{uninvoiced.length === 1 ? "" : "s"} need{uninvoiced.length === 1 ? "s" : ""} a tax invoice.
          </b>{" "}
          Oldest paid {uninvoiced[0].days === 0 ? "today" : uninvoiced[0].days + (uninvoiced[0].days === 1 ? " day ago" : " days ago")}. Make them →
        </a>
      )}

      <div className="lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="lg:border-r lg:border-slate-200/80 lg:dark:border-slate-800">
      <section className="border-b border-slate-200/80 px-4 py-4 dark:border-slate-800">
        <p className="mb-2.5 text-[15px] font-bold text-slate-900 dark:text-slate-100">Ask Anchor</p>
        <AnchorBox firstName={firstName} isAdmin={isAdmin} variant="hero" />
      </section>

      <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
        <Box
          href="/home/replies"
          icon={Reply}
          title="Reply to people"
          value={String(waiting.length)}
          sub={waiting.length === 0 ? "Everyone has an answer." : `${employers ? `${employers} ${employers === 1 ? "employer" : "employers"} first. ` : ""}Oldest has waited ${age(oldest)}.`}
          tone={employers > 0 ? "urgent" : waiting.length > 0 ? "attention" : "calm"}
        />
        <Box
          href="/home/client-replies"
          icon={MessageCircle}
          title="Client replies"
          value={String(replies.unseen)}
          sub={replies.unseen === 0 ? "No new replies from employers." : `${likes} interested${passes ? `, ${passes} ${passes === 1 ? "pass" : "passes"}` : ""} in the last 14 days.`}
          tone={replies.unseen > 0 ? "attention" : "calm"}
        />
        <Box
          href="/home/decisions"
          icon={Briefcase}
          title="Needs a decision"
          value={String(decisions)}
          sub={desk.decisions[0] ? desk.decisions[0].title : "All roles are set up and moving."}
          tone={desk.decisions.some((d) => d.tone === "urgent") ? "urgent" : decisions > 0 ? "attention" : "calm"}
        />
        <Box
          href="/home/roles"
          icon={Hourglass}
          title="Roles behind"
          value={String(behind.length)}
          sub={behind.length === 0 ? `${slow.length} slow, none behind.` : `${behind.slice(0, 2).map((r) => r.role).join(", ")}${behind.length > 2 ? ` and ${behind.length - 2} more` : ""}. ${slow.length} more are slow.`}
          tone={behind.length > 0 ? "attention" : "calm"}
        />
        <Box
          href="/home/placements"
          icon={Trophy}
          title="Placed, last 30 days"
          value={String(placed.counts["30"] ?? 0)}
          sub={`${placed.counts["90"] ?? 0} in 90 days · ${placed.counts.life ?? 0} all time`}
        />
        {isAdmin ? (
          <Box
            href="/home/fees"
            icon={IndianRupee}
            title="Fees still to collect"
            value={fees ? inr(fees.outstanding) : "—"}
            sub={fees ? `${fees.collectedCount ? `${inr(fees.collected)} collected in 30 days. ` : "Nothing collected in 30 days. "}${fees.overdueCount ? `${fees.overdueCount} overdue.` : "None overdue."}` : "Could not load fees."}
            tone={fees && fees.overdueCount > 0 ? "attention" : "calm"}
          />
        ) : (
          <Box
            href="/interviews"
            icon={CalendarClock}
            title="Interviews today"
            value={String(desk.metrics.interviewsToday.count)}
            sub={desk.metrics.interviewsToday.names.slice(0, 2).join(", ") || `${desk.metrics.offersOpen} offers open`}
          />
        )}
      </div>

        </div>
        <div>
      {desk.decisions.length > 0 && (
        <section>
          <header className="flex items-baseline justify-between gap-3 px-4 pb-2 pt-5">
            <h2 className="text-[19px] font-bold text-slate-900 dark:text-slate-100">Do these next</h2>
            <a href="/home/decisions" target="_blank" rel="noopener noreferrer" className="text-[13px] font-medium text-teal-700 dark:text-teal-300">See all ↗</a>
          </header>
          <ul>
            {desk.decisions.slice(0, 3).map((d) => (
              <li key={d.id} className="flex flex-col gap-2 border-t border-slate-200/80 px-4 py-4 sm:flex-row sm:items-center sm:gap-3 dark:border-slate-800">
                <span className={`hidden h-2 w-2 shrink-0 rounded-full sm:block ${d.tone === "urgent" ? "bg-rose-500" : d.tone === "attention" ? "bg-amber-500" : "bg-slate-400"}`} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-[16px] font-bold text-slate-900 dark:text-slate-100">{d.title}</p>
                  <p className="text-[14px] text-slate-500 dark:text-slate-400">{d.detail}</p>
                </div>
                <Link href={d.href} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border border-slate-300 px-4 py-1.5 text-[14px] font-bold text-slate-800 hover:bg-white sm:self-auto dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-800">
                  {d.actionLabel}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
        </div>
      </div>
      <p className="px-4 py-5 text-[14px] text-slate-400">The old all-in-one list is still at <a href="/home/everything" target="_blank" rel="noopener noreferrer" className="font-medium text-teal-700 dark:text-teal-300">Everything</a>.</p>
    </div>
  );
}
