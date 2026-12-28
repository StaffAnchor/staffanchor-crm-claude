// Plain-English labels and colours for a partner commission, shared by the partner portal and the admin Partners page.
export type CommissionStatus = "awaiting_joining" | "guarantee_active" | "awaiting_approval" | "approved" | "paid" | "on_hold" | "cancelled";

export const COMMISSION_LABEL: Record<CommissionStatus, string> = {
  awaiting_joining: "Waiting for joining date",
  guarantee_active: "In guarantee period",
  awaiting_approval: "Being checked",
  approved: "Approved, payment coming",
  paid: "Paid",
  on_hold: "On hold",
  cancelled: "Cancelled",
};

export const COMMISSION_TONE: Record<CommissionStatus, string> = {
  awaiting_joining: "bg-slate-100 text-slate-600",
  guarantee_active: "bg-sky-50 text-sky-700",
  awaiting_approval: "bg-amber-50 text-amber-700",
  approved: "bg-teal-50 text-teal-700",
  paid: "bg-emerald-50 text-emerald-700",
  on_hold: "bg-rose-50 text-rose-700",
  cancelled: "bg-slate-100 text-slate-400",
};

export const rupees = (n: number | null | undefined) => (n == null ? "-" : `₹${Math.round(Number(n)).toLocaleString("en-IN")}`);
export const niceDate = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "-");
