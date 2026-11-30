import type { SupabaseClient } from "@supabase/supabase-js";
import { GST_RATE, round2 } from "@/lib/invoice-pdf";

// Every tax invoice the firm has issued, from all three places they are kept: placement fees, website payments
// (Edge and Resume Writing) and the PDFs imported from before the CRM. Proformas are not tax invoices and are left out.

export type TaxInvoice = {
  key: string;
  number: string;
  /** yyyy-mm-dd, India time. */
  date: string | null;
  customer: string;
  detail: string;
  source: "Placement" | "Website" | "Imported";
  taxable: number | null;
  gst: number | null;
  total: number | null;
  note: string | null;
  /** Path in the private invoices bucket. */
  path: string | null;
};

const istDay = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const num = (v: unknown) => (v == null || v === "" ? null : Number(v));

export async function loadTaxInvoices(db: SupabaseClient): Promise<TaxInvoice[]> {
  const [fees, services, imported] = await Promise.all([
    db.from("placement_fee_tranches").select("id, amount_lakhs, final_invoice_number, final_invoiced_at, final_invoice_file_path, cancelled_at, mandates(role_title, client_name), candidate_mandate_links(candidates(full_name))").not("final_invoice_number", "is", null),
    db.from("service_invoices").select("id, kind, invoice_number, amount_inr, taxable, gst, customer_name, pdf_path, created_at"),
    db.from("historical_invoices").select("id, invoice_number, invoice_date, gross_amount, gst_amount, net_amount, needs_review, file_path, clients(name)"),
  ]);
  const failed = fees.error ?? services.error ?? imported.error;
  if (failed) throw new Error(failed.message);

  const out: TaxInvoice[] = [];
  for (const f of fees.data ?? []) {
    const m = f.mandates as unknown as { role_title: string; client_name: string } | null;
    const l = f.candidate_mandate_links as unknown as { candidates: { full_name: string } | null } | null;
    const taxable = num(f.amount_lakhs);
    const gst = taxable == null ? null : round2(taxable * GST_RATE);
    out.push({
      key: "p:" + f.id,
      number: f.final_invoice_number as string,
      date: f.final_invoiced_at ? istDay(f.final_invoiced_at as string) : null,
      customer: m?.client_name ?? "—",
      detail: [l?.candidates?.full_name, m?.role_title].filter(Boolean).join(", "),
      source: "Placement",
      taxable,
      gst,
      total: taxable == null || gst == null ? null : Math.round(taxable + gst),
      note: f.cancelled_at ? "Fee cancelled after this invoice. Ask your CA about a credit note." : null,
      path: (f.final_invoice_file_path as string | null) ?? null,
    });
  }
  for (const s of services.data ?? []) {
    out.push({
      key: "s:" + s.id,
      number: s.invoice_number as string,
      date: istDay(s.created_at as string),
      customer: (s.customer_name as string | null) ?? "—",
      detail: s.kind === "edge" ? "StaffAnchor Edge" : "Resume Writing",
      source: "Website",
      taxable: num(s.taxable),
      gst: num(s.gst),
      total: num(s.amount_inr),
      note: null,
      path: (s.pdf_path as string | null) ?? null,
    });
  }
  for (const h of imported.data ?? []) {
    const c = h.clients as unknown as { name: string } | null;
    out.push({
      key: "h:" + h.id,
      number: (h.invoice_number as string | null) ?? "—",
      date: (h.invoice_date as string | null) ?? null,
      customer: c?.name ?? "—",
      detail: "Issued before the CRM",
      source: "Imported",
      taxable: num(h.net_amount),
      gst: num(h.gst_amount),
      total: num(h.gross_amount),
      note: h.needs_review ? "Amounts read from the PDF, not checked yet" : null,
      path: (h.file_path as string | null) ?? null,
    });
  }
  return out.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || b.number.localeCompare(a.number, "en", { numeric: true }));
}
