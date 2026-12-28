// Words for the Agents page. Kept free of server code so the screen can import them.
export type ScreenAction = "call_now" | "call_probe" | "call_unknown" | "suggest_pass";
export type ChaseKind = "voice_call_now" | "voice_review" | "callback_due" | "missed_call" | "no_call_yet" | "client_feedback";

export const ACTION_LABEL: Record<ScreenAction, string> = {
  call_now: "Call today",
  call_probe: "Call and probe the gaps",
  call_unknown: "Call to fill the unknowns",
  suggest_pass: "Suggest pass",
};

export const CHASE_LABEL: Record<ChaseKind, string> = {
  voice_call_now: "Voice agent says: call this person now",
  voice_review: "Voice agent says: worth a look first",
  callback_due: "Callback due",
  missed_call: "Missed call, no message yet",
  no_call_yet: "Applied, not called yet",
  client_feedback: "Waiting on the client",
};
