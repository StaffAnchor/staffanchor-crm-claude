// When an unpaid placement fee should be billed and when the money should arrive. Plain functions.

import { BILL_BY_DAYS, PAYABLE_DAYS, addDays } from "./placements/fee-timing";

/**
 * Normally a fee is billed within 45 days of joining and paid 15 days after the invoice. A fee whose stored milestone is
 * later than the joining day (for example "90 days after joining") cannot be billed before that milestone.
 */
export function expectedDates(f: { joinedOn: string | null; milestoneOn: string | null; invoicedOn: string | null }): { billOn: string | null; payOn: string | null; milestone: boolean } {
  const milestone = !!(f.milestoneOn && f.joinedOn && f.milestoneOn > f.joinedOn);
  const billOn = milestone ? f.milestoneOn : f.joinedOn ? addDays(f.joinedOn, BILL_BY_DAYS) : f.milestoneOn;
  const from = f.invoicedOn ?? billOn;
  return { billOn, payOn: from ? addDays(from, PAYABLE_DAYS) : null, milestone };
}
