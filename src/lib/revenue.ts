import type { SupabaseClient } from "@supabase/supabase-js";
import { GST_RATE, round2 } from "@/lib/invoice-pdf";
import { expectedDates } from "@/lib/revenue-dates";
import { loadUninvoiced } from "@/lib/uninvoiced";

// One list of all revenue: invoices imported from before the CRM, every live placement fee, and website payments.
// Cancelled fees (including drops) are left out. Amounts are rupees; "net" is before GST.

export type RevenueStatus = "collected" | "awaiting" | "to_bill" | "imported";

export type RevenueLine = {
  key: string;
  source: "Placement" | "Website" | "Before CRM";
  client: string;
  detail: string;
  invoiceNo: string | null;
  /** yyyy-mm-dd. Not set until the fee has been invoiced (or paid). */
  billedOn: string | null;
  paidOn: string | null;
  net: number;
  gst: number;
  status: RevenueStatus;
  joinedOn: string | null;
  /** Unpaid placement fees only. */
  billOn: string | null;
  payOn: string | null;
  milestone: boolean;
};

const istDay = (iso: string | null | undefined) => (iso ? new Date(new Date(iso).getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10) : null);

export async function loadRevenue(db: SupabaseClient): Promise<RevenueLine[]> {
  const [fees, services, imported] = await Promise.all([
    db
      .from("placement_fee_tranches")
      .select("id, label, amount_lakhs, due_date, status, proforma_sent_at, final_invoiced_at, payment_received_at, proforma_invoice_number, final_invoice_number, mandates(role_title, client_name), candidate_mandate_links(date_of_joining, candidates(full_name))")
      .neq("status", "cancelled")
      .is("cancelled_at", null),
    db.from("service_invoices").select("id, kind, invoice_number, taxable, gst, customer_name, created_at"),
    db.from("historical_invoices").select("id, invoice_number, invoice_date, net_amount, gst_amount, clients(name)"),
  ]);
  const failed = fees.error ?? services.error ?? imported.error;
  if (failed) throw new Error(failed.message);

  const out: RevenueLine[] = [];
  for (const f of fees.data ?? []) {
    const m = f.mandates as unknown as { role_title: string; client_name: string } | null;
    const l = f.candidate_mandate_links as unknown as { date_of_joining: string | null; candidates: { full_name: string } | null } | null;
    const net = Number(f.amount_lakhs ?? 0);
    const paidOn = istDay(f.payment_received_at as string | null);
    // A proforma is the first bill; a tax invoice raised without one is the bill itself.
    const invoicedOn = istDay((f.proforma_sent_at ?? f.final_invoiced_at) as string | null);
    const status: RevenueStatus = paidOn ? "collected" : f.status === "proforma_sent" || f.status === "final_invoiced" ? "awaiting" : "to_bill";
    const joinedOn = l?.date_of_joining ?? null;
    const when = status === "collected" ? { billOn: null, payOn: null, milestone: false } : expectedDates({ joinedOn, milestoneOn: f.due_date as string | null, invoicedOn });
    out.push({
      key: "p:" + f.id,
      source: "Placement",
      client: m?.client_name ?? "Unknown client",
      detail: [l?.candidates?.full_name, m?.role_title].filter(Boolean).join(", "),
      invoiceNo: (f.final_invoice_number ?? f.proforma_invoice_number) as string | null,
      billedOn: invoicedOn ?? paidOn,
      paidOn,
      net,
      gst: round2(net * GST_RATE),
      status,
      joinedOn,
      ...when,
    });
  }
  const none = { joinedOn: null, billOn: null, payOn: null, milestone: false };
  for (const u of await loadUninvoiced(db)) {
    const day = istDay(u.paidAt);
    const net = round2(u.amount / (1 + GST_RATE));
    out.push({ key: "u:" + u.refId, source: "Website", client: u.kind === "edge" ? "StaffAnchor Edge" : "Resume Writing", detail: u.name + " (invoice not made yet)", invoiceNo: null, billedOn: day, paidOn: day, net, gst: round2(u.amount - net), status: "collected", ...none });
  }
  for (const s of services.data ?? []) {
    const day = istDay(s.created_at as string);
    out.push({
      key: "s:" + s.id,
      source: "Website",
      client: s.kind === "edge" ? "StaffAnchor Edge" : "Resume Writing",
      detail: (s.customer_name as string | null) ?? "",
      invoiceNo: s.invoice_number as string,
      billedOn: day,
      paidOn: day,
      net: Number(s.taxable ?? 0),
      gst: Number(s.gst ?? 0),
      status: "collected",
      ...none,
    });
  }
  for (const h of imported.data ?? []) {
    const c = h.clients as unknown as { name: string } | null;
    out.push({
      key: "h:" + h.id,
      source: "Before CRM",
      client: c?.name ?? "Unknown client",
      detail: "Imported invoice",
      invoiceNo: h.invoice_number as string | null,
      billedOn: h.invoice_date as string | null,
      paidOn: null,
      net: Number(h.net_amount ?? 0),
      gst: Number(h.gst_amount ?? 0),
      status: "imported",
      ...none,
    });
  }
  return out.sort((a, b) => (b.billedOn ?? "9999").localeCompare(a.billedOn ?? "9999"));
}
