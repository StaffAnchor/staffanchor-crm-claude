"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { TURN_STAGES_DONE, splitTurns, type OkEntry, type TurnRow } from "@/lib/needs-ok";

// What is waiting on you, across all roles, under the top bar of every page. It goes when the work is done,
// not when it has been read. "New" marks what arrived since you last opened or hid the bar.
type Row = TurnRow & {
  id: string;
  mandate_id: string;
  ok_asked_at: string | null;
  ok_thread: OkEntry[] | null;
  candidates: { full_name: string | null } | null;
  mandates: { role_title: string | null; status: string; is_archived: boolean | null } | null;
};

const SEEN = "turn-bar-seen";
const HIDDEN = "turn-bar-hidden";

const read = (key: string) => {
  try {
    return Number(window.localStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
};
const write = (key: string, value: number) => {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {}
};

const at = (r: Row) => Date.parse(r.ok_asked_at ?? "") || 0;

function says(r: Row) {
  const thread = r.ok_thread ?? [];
  const last = thread[thread.length - 1];
  const who = last?.name?.split(" ")[0] ?? "A teammate";
  const what =
    r.ok_status === "waiting" ? (last?.action === "answer" ? `${who} has checked, waiting for your answer` : `${who} asks for your OK`)
    : r.ok_status === "check" ? `${who} asks you to check`
    : thread.some((e) => e.action === "ask") ? `${who} said go ahead`
    : `${who} assigned this person to you`;
  return `${what}${last?.note ? `: “${last.note}”` : ""}`;
}

export default function TurnBar({ viewerId, isAdmin, isReviewer }: { viewerId: string; isAdmin: boolean; isReviewer: boolean }) {
  const pathname = usePathname();
  const [items, setItems] = useState<Row[]>([]);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [seen, setSeen] = useState(0);
  const [hidden, setHidden] = useState(0);

  const load = useCallback(async () => {
    const { data, error } = await createClient()
      .from("candidate_mandate_links")
      .select("id, mandate_id, ok_status, ok_thread, ok_reviewer, ok_asked_by, ok_asked_at, candidates(full_name), mandates(role_title, status, is_archived)")
      .in("ok_status", ["waiting", "check", "ok"])
      .eq("in_shortlist", false)
      .not("stage", "in", TURN_STAGES_DONE);
    if (error) return;
    const open = ((data ?? []) as unknown as Row[]).filter((r) => r.mandates && r.mandates.status !== "closed" && !r.mandates.is_archived);
    const mine = splitTurns(open, { id: viewerId, isAdmin, isReviewer }).yours.flatMap((g) => g.rows);
    setItems(mine.sort((a, b) => at(b) - at(a)));
    setSeen(read(SEEN));
    setHidden(read(HIDDEN));
  }, [viewerId, isAdmin, isReviewer]);

  // On every page change, every minute, and when coming back to the tab.
  useEffect(() => {
    const now = window.setTimeout(load, 0);
    const timer = window.setInterval(load, 60_000);
    window.addEventListener("focus", load);
    return () => {
      window.clearTimeout(now);
      window.clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, [load, pathname]);

  useEffect(() => {
    if (paused || items.length < 2) return;
    const timer = window.setInterval(() => setIndex((i) => i + 1), 6_000);
    return () => window.clearInterval(timer);
  }, [paused, items.length]);

  if (!items.length) return null;
  const n = items.length;
  const current = items[((index % n) + n) % n];
  const fresh = items.filter((r) => at(r) > seen).length;
  const newest = at(items[0]);
  const collapsed = newest <= hidden;
  const markSeen = () => {
    write(SEEN, newest);
    setSeen(newest);
  };
  const toggle = (value: number) => {
    write(HIDDEN, value);
    setHidden(value);
    markSeen();
  };

  if (collapsed) {
    return (
      <div className="flex justify-end px-3 pb-1.5 sm:px-5">
        <button type="button" onClick={() => toggle(0)} className="rounded-full bg-amber-100 px-3 py-1 text-[13px] font-semibold text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">Your turn {n}</button>
      </div>
    );
  }
  return (
    <div role="status" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} className="flex items-center gap-2 border-t border-amber-200 bg-amber-50 px-3 py-1.5 text-[13px] text-amber-950 sm:px-5 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
      <Link href="/waiting-ok" onClick={markSeen} className="shrink-0 rounded-full bg-amber-500 px-2.5 py-0.5 font-bold text-slate-900">Your turn {n}</Link>
      {fresh > 0 && <span className="hidden shrink-0 rounded-full bg-rose-600 px-2 py-0.5 text-[12px] font-bold text-white sm:inline">{fresh} new</span>}
      <p className="min-w-0 flex-1 truncate">
        <span className="font-semibold">{current.candidates?.full_name ?? "Candidate"}</span>
        <span className="hidden text-amber-800 sm:inline dark:text-amber-300"> · {current.mandates?.role_title}</span> · {says(current)}
      </p>
      <Link href={`/mandates/${current.mandate_id}?person=${current.id}`} onClick={markSeen} className="shrink-0 rounded-lg bg-slate-900 px-3 py-1 font-semibold text-white dark:bg-amber-100 dark:text-slate-900">Open</Link>
      {n > 1 && (
        <span className="hidden shrink-0 items-center sm:inline-flex">
          <button type="button" aria-label="Previous" onClick={() => setIndex((i) => i - 1)} className="rounded p-1 hover:bg-amber-100 dark:hover:bg-amber-900"><ChevronLeft className="h-4 w-4" /></button>
          <span className="tabular-nums">{(((index % n) + n) % n) + 1}/{n}</span>
          <button type="button" aria-label="Next" onClick={() => setIndex((i) => i + 1)} className="rounded p-1 hover:bg-amber-100 dark:hover:bg-amber-900"><ChevronRight className="h-4 w-4" /></button>
        </span>
      )}
      <button type="button" onClick={() => toggle(newest)} title="Tuck away until something new arrives" className="shrink-0 font-medium underline">Hide</button>
    </div>
  );
}
