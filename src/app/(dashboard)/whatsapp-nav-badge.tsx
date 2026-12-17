"use client";

import { useCallback, useState } from "react";
import { usePoll } from "@/lib/use-poll";

const EVERY = 180_000;

// The menu draws this badge more than once (side rail and phone menu), so they share one answer instead of each asking.
let shared: { at: number; value: Promise<number | null> } | null = null;
function needsReply(): Promise<number | null> {
  if (shared && Date.now() - shared.at < 25_000) return shared.value;
  const value = fetch("/api/whatsapp/summary")
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => (d ? (d.needsReply ?? 0) : null))
    .catch(() => null);
  shared = { at: Date.now(), value };
  return value;
}

// Green count on the WhatsApp tab: conversations where the last message is theirs.
export default function WhatsAppNavBadge() {
  const [n, setN] = useState(0);
  const load = useCallback(() => {
    void needsReply().then((v) => {
      if (v != null) setN(v);
    });
  }, []);
  usePoll(load, EVERY);
  if (n <= 0) return null;
  return (
    <span className="ml-1.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-emerald-500 px-1 text-xs font-semibold tabular-nums text-white">{n}</span>
  );
}
