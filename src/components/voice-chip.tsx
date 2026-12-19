import { Mic } from "lucide-react";

// The one way the CRM says "this person has recorded a voice note", solid so it is seen while scanning a list.
export const voiceChipClass = "inline-flex shrink-0 items-center gap-1 rounded-full bg-teal-600 px-2 py-0.5 text-[12px] font-semibold text-white";

export function VoiceChip({ title = "Has a voice note" }: { title?: string }) {
  return (
    <span className={voiceChipClass} title={title}>
      <Mic className="h-3 w-3" /> Voice note
    </span>
  );
}
