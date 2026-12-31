import { Phone } from "lucide-react";
import { AI_CALL_CHIP, type AiCallInfo } from "@/lib/voice/ai-call-info";

// The latest AI call to this person on this role, on their profile pane: when it happened, how long it ran, and what it found.
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : null);
const mins = (s: number | null) => (s ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s` : null);

export default function AiCallCard({ info }: { info: AiCallInfo }) {
  const chip = AI_CALL_CHIP[info.state];
  const meta = [when(info.at), info.state === "summary" || info.state === "reading" ? mins(info.durationS) : null, info.tries > 1 ? `${info.tries} tries` : null].filter(Boolean).join(" · ");
  const note =
    info.state === "waiting" ? "Waiting its turn. It will call within the calling hours, 11 am to 7:30 pm, Monday to Saturday."
    : info.state === "calling" ? "On the call now. The summary appears here within a minute of the call ending."
    : info.state === "reading" ? "The call has ended. The summary is being written."
    : info.state === "no_answer" ? "They did not pick up. The agent tries again, and a WhatsApp goes out after the first miss."
    : info.state === "failed" ? "The call could not be placed. Check the number, or call them yourself."
    : null;
  return (
    <section aria-label="AI call" className="mx-5 mt-4 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
      <p className="flex flex-wrap items-center gap-2 text-[12px] font-medium uppercase tracking-wide text-slate-500">
        <Phone className="h-3.5 w-3.5" /> AI call
        <span className={`rounded-full px-2 py-0.5 text-[12px] font-semibold normal-case tracking-normal ${chip.cls}`}>{chip.text.replace("AI call · ", "")}</span>
        {meta && <span className="normal-case tracking-normal text-slate-400">{meta}</span>}
      </p>
      {note && <p className="mt-2 text-[14px] text-slate-600 dark:text-slate-300">{note}</p>}
      {info.state === "summary" && (
        <>
          {info.headline && <p className="mt-2 text-[15px] font-semibold text-slate-900 dark:text-slate-100">{info.headline}</p>}
          {info.summary && <p className="mt-1 text-[14px] leading-relaxed text-slate-700 dark:text-slate-200">{info.summary}</p>}
          {info.why.length > 0 && (
            <ul className="mt-2 list-disc space-y-0.5 pl-5 text-[13px] text-slate-600 dark:text-slate-300">
              {info.why.map((w) => <li key={w}>{w}</li>)}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
