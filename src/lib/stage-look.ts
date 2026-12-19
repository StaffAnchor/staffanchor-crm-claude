// One colour per stage, so where a person is can be read without reading.
// Fixed hex values on purpose: the app theme turns sky, violet and blue into teal, which would make stages look alike.
type Look = { label: string; dot: string; soft: string; solid: string };

const look = (label: string, dot: string, soft: string, solid: string): Look => ({ label, dot, soft, solid });

export const STAGE_LOOK: Record<string, Look> = {
  sourced: look("Sourced", "bg-slate-400", "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200", "bg-slate-600 text-white"),
  screened: look("Screened", "bg-[#0891b2]", "bg-[#cffafe] text-[#155e75] dark:bg-[#083344] dark:text-[#a5f3fc]", "bg-[#0e7490] text-white"),
  shortlisted: look("Shortlisted", "bg-[#8b5cf6]", "bg-[#ede9fe] text-[#5b21b6] dark:bg-[#2e1065] dark:text-[#ddd6fe]", "bg-[#6d28d9] text-white"),
  submitted: look("Submitted", "bg-[#2563eb]", "bg-[#dbeafe] text-[#1e40af] dark:bg-[#172554] dark:text-[#bfdbfe]", "bg-[#1d4ed8] text-white"),
  client_interview: look("Interview", "bg-amber-500", "bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200", "bg-amber-600 text-white"),
  client_shortlisted: look("Client shortlisted", "bg-[#f97316]", "bg-[#ffedd5] text-[#9a3412] dark:bg-[#431407] dark:text-[#fed7aa]", "bg-[#c2410c] text-white"),
  offer: look("Offer", "bg-teal-500", "bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-200", "bg-teal-600 text-white"),
  placed: look("Placed", "bg-emerald-600", "bg-emerald-200 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200", "bg-emerald-700 text-white"),
  pulled_back: look("Pulled back", "bg-stone-400", "bg-stone-200 text-stone-800 dark:bg-stone-800 dark:text-stone-200", "bg-stone-600 text-white"),
  rejected: look("Rejected", "bg-rose-500", "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-200", "bg-rose-600 text-white"),
};

export const stageLook = (stage: string): Look => STAGE_LOOK[stage] ?? look(stage.replace(/_/g, " "), "bg-slate-400", "bg-slate-100 text-slate-700", "bg-slate-600 text-white");

// The road a person travels, for the progress line.
export const JOURNEY = ["sourced", "screened", "shortlisted", "submitted", "client_interview", "offer", "placed"];
