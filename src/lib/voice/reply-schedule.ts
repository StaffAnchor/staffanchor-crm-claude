import { callbackFromText } from "@/lib/voice/sarvam";
import { clampToWindow } from "@/lib/voice/policy";

// "Call me at 3pm", "tomorrow morning", "in 2 hours", "kal 4 baje": a WhatsApp reply that names a time. Returns when to call, moved
// into calling hours, or null when the message does not clearly name a time (so an ordinary reply is never mistaken for one).

const WORD_NUM: Record<string, number> = { an: 1, a: 1, one: 1, two: 2, three: 3, four: 4, five: 5 };
const CLOCK = /\b\d{1,2}(?::\d{2})?\s*(am|pm)\b|\b\d{1,2}:\d{2}\b|\b(at|around|by|after)\s+\d{1,2}\b|\b\d{1,2}\s*(baje|o'?clock)\b/;
const DAY_WORD = /\b(today|tonight|tomorrow|day after tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|morning|afternoon|evening)\b|\bkal\b|\baaj\b/;
const RELATIVE = /\bin\s+(an?|\d+|one|two|three|four|five)\s+(hour|hr|minute|min)s?\b/;

export function timeFromReply(text: string | null | undefined, now = new Date()): Date | null {
  const raw = (text ?? "").trim();
  if (!raw || raw.length > 200) return null;
  const t = raw.toLowerCase().replace(/\bkal\b/g, "tomorrow").replace(/\baaj\b/g, "today");

  const rel = t.match(RELATIVE);
  if (rel) {
    const n = /^\d+$/.test(rel[1]) ? Number(rel[1]) : WORD_NUM[rel[1]] ?? 1;
    const ms = /^(hour|hr)/.test(rel[2]) ? n * 3_600_000 : n * 60_000;
    return clampToWindow(new Date(now.getTime() + Math.max(ms, 30 * 60_000)));
  }
  const clock = CLOCK.test(t);
  const day = DAY_WORD.test(t);
  if (!clock && !day) return null;
  // A time with no day means the next time it comes round: later today if it is still ahead, otherwise tomorrow.
  const at = callbackFromText(day ? t : `today ${t}`, now);
  return clampToWindow(at);
}

/** How the time reads in the confirmation, in India time: "Thu 1 Jan, 3:00 pm". */
export function whenText(d: Date): string {
  return d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
}
