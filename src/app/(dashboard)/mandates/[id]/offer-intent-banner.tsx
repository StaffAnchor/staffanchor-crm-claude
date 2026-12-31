"use client";

import { useState } from "react";
import { BadgeCheck } from "lucide-react";

// The client pressed "Make an offer" in the portal. This is the one step that turns that into an Offer on our side.
// Confirm moves the person to Offer. It never marks them Placed: that stays a separate step with a joining date, because it starts the fee.
export default function OfferIntentBanner({
  name,
  busy,
  onConfirm,
  onClear,
}: {
  name: string;
  busy: boolean;
  onConfirm: () => Promise<void>;
  onClear: () => Promise<void>;
}) {
  const [clearing, setClearing] = useState(false);
  return (
    <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-4 dark:border-teal-900 dark:bg-teal-950/30">
      <p className="flex items-center gap-2 text-[14px] font-semibold text-teal-900 dark:text-teal-100">
        <BadgeCheck className="h-4 w-4 shrink-0" aria-hidden /> The client wants to make an offer to {name}
      </p>
      <p className="mt-1 text-[13px] text-slate-600 dark:text-slate-300">
        Confirm once you have spoken to them. This moves {name} to Offer. Placed, and the fee, starts only when you mark them Placed with a joining date.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => void onConfirm()}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-teal-600 px-4 text-[14px] font-semibold text-white shadow-sm ring-1 ring-teal-700 transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Confirm offer
        </button>
        {clearing ? (
          <span className="flex items-center gap-2 text-[13px] text-slate-600 dark:text-slate-300">
            The client&apos;s Make an offer button comes back.
            <button type="button" disabled={busy} onClick={() => void onClear()} className="font-semibold text-rose-700 underline underline-offset-2 disabled:opacity-50 dark:text-rose-300">
              Clear it
            </button>
            <button type="button" onClick={() => setClearing(false)} className="underline underline-offset-2">
              Keep it
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => setClearing(true)} className="text-[13px] text-slate-500 underline underline-offset-2 hover:text-slate-800 dark:hover:text-slate-200">
            Pressed by mistake?
          </button>
        )}
      </div>
    </div>
  );
}
