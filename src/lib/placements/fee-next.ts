// The one next step for a fee. Plain functions, used by Placements and Billing so the two can never disagree.
// The usual order is: proforma invoice, payment, tax invoice. A tax invoice may also be raised first.

export type FeeState = {
  id: string;
  label: string;
  /** The day the fee can be billed from. */
  dueDate: string | null;
  /** Pre-GST rupees. */
  amount: number;
  status: string;
  proformaNo: string | null;
  proformaFile: boolean;
  proformaSentAt: string | null;
  proformaEmailedAt: string | null;
  proformaEmailedTo: string | null;
  taxNo: string | null;
  taxFile: boolean;
  taxEmailedAt: string | null;
  paidAt: string | null;
  /** When the payment was recorded here. */
  paidMarkedAt: string | null;
  reminderCount: number;
  lastReminderAt: string | null;
};

export type FeeStep = "make_proforma" | "send_proforma" | "await_payment" | "make_tax" | "send_tax" | "done";

export const GST_RATE = 0.18;
export const withGst = (amount: number) => Math.round(amount * (1 + GST_RATE));

export function nextFeeStep(f: FeeState): FeeStep {
  if (f.taxNo || f.status === "final_invoiced") {
    if (f.taxFile && !f.taxEmailedAt) return "send_tax";
    return f.paidAt ? "done" : "await_payment";
  }
  if (f.paidAt) return "make_tax";
  if (f.status === "proforma_sent") return f.proformaFile && !f.proformaEmailedAt ? "send_proforma" : "await_payment";
  return "make_proforma";
}

/** The columns a fee needs, and the row turned into a FeeState. */
export const FEE_COLUMNS =
  "id, link_id, label, amount_lakhs, due_date, status, proforma_sent_at, final_invoiced_at, payment_received_at, payment_marked_at, cancelled_at, proforma_invoice_number, final_invoice_number, proforma_file_path, final_invoice_file_path, proforma_emailed_at, proforma_emailed_to, final_emailed_at, proforma_reminder_count, proforma_last_reminder_at";

export type FeeDbRow = {
  id: string;
  label: string | null;
  amount_lakhs: number | string | null;
  due_date: string | null;
  status: string;
  proforma_sent_at: string | null;
  payment_received_at: string | null;
  payment_marked_at: string | null;
  proforma_invoice_number: string | null;
  final_invoice_number: string | null;
  proforma_file_path: string | null;
  final_invoice_file_path: string | null;
  proforma_emailed_at: string | null;
  proforma_emailed_to: string | null;
  final_emailed_at: string | null;
  proforma_reminder_count: number | null;
  proforma_last_reminder_at: string | null;
};

export function toFeeState(r: FeeDbRow): FeeState {
  return {
    id: r.id,
    label: r.label ?? "Placement",
    dueDate: r.due_date,
    amount: Number(r.amount_lakhs ?? 0),
    status: r.status,
    proformaNo: r.proforma_invoice_number,
    proformaFile: !!r.proforma_file_path,
    proformaSentAt: r.proforma_sent_at,
    proformaEmailedAt: r.proforma_emailed_at,
    proformaEmailedTo: r.proforma_emailed_to,
    taxNo: r.final_invoice_number,
    taxFile: !!r.final_invoice_file_path,
    taxEmailedAt: r.final_emailed_at,
    paidAt: r.payment_received_at,
    paidMarkedAt: r.payment_marked_at,
    reminderCount: r.proforma_reminder_count ?? 0,
    lastReminderAt: r.proforma_last_reminder_at,
  };
}
