"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { ClaimInfo } from "@/lib/claims";
import ContactGuard, { okToContact } from "./contact-guard";

type State = { roles: { mandateId: string; role: string }[]; info: ClaimInfo; isAdmin: boolean };

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
const verb = (c: string, k: string) => (c === "call" ? (k === "no_answer" ? "called, no answer" : k === "reached" ? "spoke to them" : "called") : c === "email" ? "emailed" : "messaged");

// Everything about claims for one person, wherever they are open: who holds them on each role, take or let go, and a
// warning on the contact buttons inside it.
export default function ClaimScope({ candidateId, name, version, children }: { candidateId: string; name: string; version?: string | number; children?: ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState<{ id: string; data: State } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/claims?candidateId=${candidateId}`, { cache: "no-store" }).catch(() => null);
    if (res?.ok) setState({ id: candidateId, data: (await res.json()) as State });
  }, [candidateId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the request returns
    void load();
  }, [load, version]);

  const data = state?.id === candidateId ? state.data : null;

  async function act(action: "claim" | "release" | "takeover", mandateId: string) {
    if (action === "claim" && !okToContact(name, data?.info.claims)) return;
    if (action === "takeover" && !window.confirm(`Take ${name} over from your teammate on this role?`)) return;
    setBusy(mandateId);
    setErr(null);
    const res = await fetch("/api/claims", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ candidateId, mandateId, action }) }).catch(() => null);
    if (!res?.ok) setErr(((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? "That did not work. Try again.");
    await load();
    setBusy(null);
    router.refresh();
  }

  const button = "shrink-0 rounded-lg px-3 py-1.5 text-[13px] font-semibold disabled:opacity-60";
  const primary = `${button} bg-teal-600 text-white hover:bg-teal-700`;
  const quiet = `${button} text-slate-600 ring-1 ring-slate-300 hover:bg-white dark:text-slate-300 dark:ring-slate-600`;
  const last = data?.info.lastTouch;

  return (
    <ContactGuard candidateId={candidateId} name={name} claims={data?.info.claims} onContact={() => void load()}>
      {data && (data.roles.length > 0 || last || data.info.unreachable) && (
        <div className="mb-3 space-y-2 rounded-xl bg-slate-50 px-3 py-2.5 text-[14px] text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
          {data.roles.map((r) => {
            const claim = data.info.claims.find((c) => c.mandateId === r.mandateId);
            return (
              <div key={r.mandateId} className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0">
                  {!claim ? (
                    <>No one has claimed them for {r.role}.</>
                  ) : claim.mine ? (
                    <span className="font-medium text-teal-800 dark:text-teal-200">You claimed them for {r.role}. It lapses on {day(claim.expiresAt)} if you do not contact them.</span>
                  ) : (
                    <span className="font-medium text-amber-700 dark:text-amber-400">Claimed for {r.role} by {claim.byName} since {day(claim.since)}.</span>
                  )}
                </span>
                {!claim ? (
                  <button type="button" disabled={busy === r.mandateId} onClick={() => act("claim", r.mandateId)} className={primary}>I&apos;ll reach out</button>
                ) : claim.mine ? (
                  <button type="button" disabled={busy === r.mandateId} onClick={() => act("release", r.mandateId)} className={quiet}>Let go</button>
                ) : data.isAdmin ? (
                  <button type="button" disabled={busy === r.mandateId} onClick={() => act("takeover", r.mandateId)} className={quiet}>Take over</button>
                ) : null}
              </div>
            );
          })}
          {data.info.unreachable && <p className="text-rose-600">{data.info.unreachable.wrongNumber ? "The number was wrong." : `No answer after ${data.info.unreachable.tries} tries.`} Try another way to reach them.</p>}
          {last && <p className="text-[13px] text-slate-500">Last contact: {last.byName} {verb(last.channel, last.kind)} on {day(last.at)}.</p>}
          {err && <p className="text-rose-600">{err}</p>}
        </div>
      )}
      {children}
    </ContactGuard>
  );
}
