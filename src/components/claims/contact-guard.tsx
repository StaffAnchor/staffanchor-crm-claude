"use client";

import type { MouseEvent, ReactNode } from "react";
import type { Claim } from "@/lib/claims";

// Before contacting someone a teammate has claimed, ask. Returns false when the recruiter backs out.
export function okToContact(name: string, claims: Claim[] | undefined): boolean {
  const others = (claims ?? []).filter((c) => !c.mine);
  if (!others.length) return true;
  const who = others.map((c) => `${c.byName} has claimed ${name} for ${c.role}`).join("\n");
  return window.confirm(`${who}.\n\nContact them anyway?`);
}

// Tells the CRM the recruiter is about to get in touch, so it can claim the person when the role is clear.
// The same question when the claims are not on the screen yet.
export async function confirmClaims(candidateId: string, name = "this person"): Promise<boolean> {
  const res = await fetch(`/api/claims?candidateId=${candidateId}`, { cache: "no-store" }).catch(() => null);
  if (!res?.ok) return true; // never block a contact because the check failed
  const d = (await res.json().catch(() => null)) as { info?: { claims: Claim[] } } | null;
  return okToContact(name, d?.info?.claims);
}

export async function noteIntent(candidateId: string, mandateId?: string | null) {
  await fetch("/api/claims", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ candidateId, mandateId: mandateId ?? undefined, action: "intent" }) }).catch(() => null);
}

// Wraps any part of a screen about one person. Phone, WhatsApp and email links inside it warn first and then claim.
// Buttons marked data-contact="ask" (in-app sends, which claim on the server) only warn.
export default function ContactGuard({ candidateId, mandateId, name, claims, onContact, className = "contents", children }: { candidateId: string; mandateId?: string | null; name: string; claims: Claim[] | undefined; onContact?: () => void; className?: string; children: ReactNode }) {
  function capture(e: MouseEvent<HTMLDivElement>) {
    const el = (e.target as HTMLElement).closest<HTMLElement>('a[href^="tel:"],a[href^="mailto:"],a[href*="wa.me/"],a[href*="api.whatsapp.com/"],a[href^="https://web.whatsapp.com/"],a[href^="whatsapp:"],[data-contact]');
    // WhatsApp menus do their own check, so the question is never asked twice.
    if (!el || el.closest("[data-claim-handled]")) return;
    if (!okToContact(name, claims)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (el.dataset.contact !== "ask") void noteIntent(candidateId, mandateId).then(() => onContact?.());
  }
  return (
    <div className={className} onClickCapture={capture}>
      {children}
    </div>
  );
}
