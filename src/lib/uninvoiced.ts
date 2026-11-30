import type { SupabaseClient } from "@supabase/supabase-js";
import { TIERS, type TierKey } from "@/lib/resume-orders/core";

// Website (individual customer) payments that do not have a tax invoice yet. Invoices are made by hand, so these are
// the reminder list. A combo's one invoice sits on the booking, so its resume order is not listed on its own.

export type Uninvoiced = {
  kind: "edge" | "resume";
  refId: string;
  name: string;
  what: string;
  amount: number;
  paidAt: string;
  /** Whole days since the payment. */
  days: number;
};

export async function loadUninvoiced(db: SupabaseClient): Promise<Uninvoiced[]> {
  const [bookings, orders, invoices] = await Promise.all([
    db.from("pro_bookings").select("id, name, service_slug, amount_inr, paid_at, created_at").eq("status", "paid").gt("amount_inr", 0),
    db.from("resume_orders").select("id, name, tier, amount_inr, paid_at, created_at").in("status", ["paid", "details_received", "draft_sent", "revision", "completed"]).is("booking_id", null).gt("amount_inr", 0),
    db.from("service_invoices").select("kind, ref_id"),
  ]);
  const failed = bookings.error ?? orders.error ?? invoices.error;
  if (failed) throw new Error(failed.message);
  const done = new Set((invoices.data ?? []).map((i) => i.kind + ":" + i.ref_id));
  const since = (iso: string) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000));

  const out: Uninvoiced[] = [];
  for (const b of bookings.data ?? []) {
    if (done.has("edge:" + b.id)) continue;
    const paidAt = (b.paid_at ?? b.created_at) as string;
    out.push({ kind: "edge", refId: b.id as string, name: b.name as string, what: "StaffAnchor Edge: " + String(b.service_slug).replace(/-/g, " "), amount: Number(b.amount_inr), paidAt, days: since(paidAt) });
  }
  for (const o of orders.data ?? []) {
    if (done.has("resume:" + o.id)) continue;
    const paidAt = (o.paid_at ?? o.created_at) as string;
    out.push({ kind: "resume", refId: o.id as string, name: o.name as string, what: "Resume Writing: " + (TIERS[o.tier as TierKey]?.label ?? o.tier), amount: Number(o.amount_inr), paidAt, days: since(paidAt) });
  }
  return out.sort((a, b) => a.paidAt.localeCompare(b.paidAt));
}
