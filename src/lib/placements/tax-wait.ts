// A day's gap between recording a payment and making the tax invoice, so a wrong entry can be undone first.

const istDay = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** The first day the tax invoice can be made, or null if it can be made now. Counted from when the payment was recorded. */
export function taxInvoiceFrom(markedAt: string | null, paidAt: string | null, now: Date = new Date()): string | null {
  const base = markedAt ?? paidAt;
  if (!base) return null;
  const from = new Date(Date.parse(istDay(base) + "T00:00:00Z") + 86_400_000).toISOString().slice(0, 10);
  return istDay(now.toISOString()) >= from ? null : from;
}
