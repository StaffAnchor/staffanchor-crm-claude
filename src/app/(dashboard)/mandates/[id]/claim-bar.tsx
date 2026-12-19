"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ClaimInfo } from "@/lib/claims";
import { callName } from "@/lib/display";
import { okToContact } from "@/components/claims/contact-guard";

const when = (iso: string) => {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
};
const verb = (c: string, k: string) => (c === "call" ? (k === "no_answer" ? "called, no answer" : k === "reached" ? "spoke to them" : "called") : c === "email" ? "emailed" : "messaged");

// A small line on each row: who is reaching out, or who last got in touch.
export function ClaimChip({ info, mandateId, quiet = false }: { info?: ClaimInfo; mandateId: string; quiet?: boolean }) {
  if (!info) return null;
  const mine = info.claims.find((c) => c.mine && c.mandateId === mandateId);
  const other = info.claims.find((c) => !c.mine);
  if (other) {
    const sameRole = other.mandateId === mandateId;
    return <span className="mt-0.5 block truncate text-[12px] font-medium text-amber-700 dark:text-amber-400" title={sameRole ? "Another recruiter has said they will reach out to this person for this role" : "Another recruiter is reaching out to this person about a different role"}>{other.byName} is reaching out{sameRole ? "" : " (other role)"}</span>;
  }
  const mineElsewhere = !mine && info.claims.some((c) => c.mine);
  if (mine || mineElsewhere) return <span className="mt-0.5 block truncate text-[12px] font-medium text-teal-700 dark:text-teal-300">You are reaching out{mineElsewhere ? " (other role)" : ""}</span>;
  if (info.unreachable) return <span className="mt-0.5 block truncate text-[12px] text-rose-600">{info.unreachable.wrongNumber ? "Wrong number" : `No answer, tried ${info.unreachable.tries} times`}</span>;
  if (info.lastTouch) return <span className="mt-0.5 block truncate text-[12px] text-slate-500">{info.lastTouch.byName} {verb(info.lastTouch.channel, info.lastTouch.kind)} {when(info.lastTouch.at)}</span>;
  // In a long list, saying it on every row is noise.
  return quiet ? null : <span className="mt-0.5 block truncate text-[12px] text-slate-400">Nobody has contacted yet</span>;
}

// In the open profile: say who is on this person, and let the recruiter take or let go of them.
export function ClaimBar({ candidateId, mandateId, name, info, isAdmin = false }: { candidateId: string; mandateId: string; name: string; info?: ClaimInfo; isAdmin?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const mine = info?.claims.find((c) => c.mine && c.mandateId === mandateId);
  // A teammate's claim on this role matters most; one on another role is only a warning.
  const taken = info?.claims.find((c) => !c.mine && c.mandateId === mandateId);
  const other = taken ?? info?.claims.find((c) => !c.mine);

  async function call(action: "claim" | "release" | "takeover") {
    if (action === "claim" && !okToContact(name, info?.claims)) return;
    if (action === "takeover" && !window.confirm(`Take ${name} over from ${taken?.byName} on this role?`)) return;
    setBusy(true);
    setErr(null);
    const res = await fetch("/api/claims", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ candidateId, mandateId, action }) });
    setBusy(false);
    if (!res.ok) {
      setErr(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "That did not work. Try again.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
      <div className="min-w-0 text-[13px] text-slate-600 dark:text-slate-300">
        {mine ? (
          <span>You are reaching out. It lapses on {new Date(mine.expiresAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} if you do not contact them.</span>
        ) : other ? (
          <span className="font-medium text-amber-700 dark:text-amber-400">{other.byName} is reaching out since {when(other.since)}{other.mandateId === mandateId ? "" : " (about another role)"}.</span>
        ) : info?.unreachable ? (
          <span className="text-rose-600">{info.unreachable.wrongNumber ? "The number was wrong." : `No answer after ${info.unreachable.tries} tries.`} Try another way to reach them.</span>
        ) : info?.lastTouch ? (
          <span>{info.lastTouch.byName} {verb(info.lastTouch.channel, info.lastTouch.kind)} {when(info.lastTouch.at)}. No one has said they will reach out.</span>
        ) : (
          <span>Nobody has contacted {callName(name)} yet.</span>
        )}
        {err && <span className="ml-2 text-rose-600">{err}</span>}
      </div>
      {mine ? (
        <button type="button" onClick={() => call("release")} disabled={busy} className="shrink-0 rounded-lg px-3 py-1.5 text-[13px] font-medium text-slate-600 ring-1 ring-slate-300 hover:bg-white disabled:opacity-60 dark:text-slate-300 dark:ring-slate-600">Let go</button>
      ) : taken ? (
        isAdmin ? <button type="button" onClick={() => call("takeover")} disabled={busy} className="shrink-0 rounded-lg px-3 py-1.5 text-[13px] font-medium text-slate-600 ring-1 ring-slate-300 hover:bg-white disabled:opacity-60 dark:text-slate-300 dark:ring-slate-600">Take over</button> : null
      ) : (
        <button type="button" onClick={() => call("claim")} disabled={busy} className="shrink-0 text-[13px] font-semibold text-teal-700 hover:underline disabled:opacity-60 dark:text-teal-300">{busy ? "Saving…" : "I'm taking this"}</button>
      )}
    </div>
  );
}
