"use client";

import { UserPlus } from "lucide-react";

// A small button at the top of the role: how many people applied to it in the last 48 hours. Clicking it opens the
// Pipeline and shows just those people (the list listens for this event; the × on its chip goes back).
export const PIPELINE_FILTER_EVENT = "pipeline:filter";

export default function AppliedRecentButton({ count, variant = "pill" }: { count: number; variant?: "pill" | "stat" | "soft" }) {
  if (variant === "stat") {
    if (count === 0) return <span className="text-[24px] font-semibold leading-none text-slate-300 dark:text-slate-600" title="Nobody has applied to this role through the job link in the last 48 hours">{"\u2013"}</span>;
    return (
      <button
        type="button"
        onClick={() => {
          window.dispatchEvent(new CustomEvent(PIPELINE_FILTER_EVENT, { detail: "applied48" }));
          history.replaceState(null, "", window.location.pathname + window.location.search);
          window.location.hash = "pipeline";
        }}
        className="inline-flex items-center rounded-full bg-teal-600 px-3 py-0.5 text-[16px] font-semibold text-white hover:bg-teal-700"
        title={`${count} applied in the last 48 hours. Click to see them.`}
      >
        +{count}
      </button>
    );
  }
  if (variant === "soft") {
    if (count === 0) return null;
    return (
      <button
        type="button"
        onClick={() => {
          window.dispatchEvent(new CustomEvent(PIPELINE_FILTER_EVENT, { detail: "applied48" }));
          history.replaceState(null, "", window.location.pathname + window.location.search);
          window.location.hash = "pipeline";
        }}
        className="inline-flex h-7 items-center gap-1.5 rounded-full bg-teal-50 px-3 text-[13px] font-semibold text-teal-800 ring-1 ring-teal-200 transition hover:bg-teal-100 dark:bg-teal-950/40 dark:text-teal-200 dark:ring-teal-800"
        title="Show the people who applied through the job link in the last 48 hours"
      >
        <UserPlus className="h-3.5 w-3.5" /> {count} applied in 48 hours
      </button>
    );
  }
  if (count === 0) {
    return (
      <span className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[13px] text-slate-400 ring-1 ring-slate-200 dark:ring-slate-700" title="Nobody has applied to this role through the job link in the last 48 hours">
        <UserPlus className="h-3.5 w-3.5" /> 0 applied in 48 hours
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={() => {
        window.dispatchEvent(new CustomEvent(PIPELINE_FILTER_EVENT, { detail: "applied48" }));
        // Open the Pipeline tab (the tabs react to the link's #pipeline), even when the link is already in the address bar.
        history.replaceState(null, "", window.location.pathname + window.location.search);
        window.location.hash = "pipeline";
      }}
      className="inline-flex h-7 items-center gap-1.5 rounded-full bg-teal-600 px-3 text-[13px] font-semibold text-white hover:bg-teal-700"
      title="Show the people who applied in the last 48 hours"
    >
      <UserPlus className="h-3.5 w-3.5" /> {count} applied in 48 hours
    </button>
  );
}
